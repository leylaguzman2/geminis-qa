// COPIA de test/utils/claude/cliente.ts para los scripts (.mts): el proyecto es «commonjs» y Node no
// deja importar ese .ts desde un .mts. Si cambia uno, cambie el otro igual.
import { spawn } from 'child_process'
import crypto from 'crypto'
import dotenv from 'dotenv'
import fs from 'fs'
import os from 'os'
import path from 'path'

// Juez con CLAUDE usando la SUSCRIPCIÓN de Claude (no una API key).
// Llama a Claude Code en modo no interactivo (`claude -p`), que usa la sesión que
// inició en esta computadora con `claude` → /login (o el token de `claude setup-token`
// en CLAUDE_CODE_OAUTH_TOKEN). Requisitos: Claude Code instalado y sesión iniciada
// con una cuenta Pro, Max, Team o Enterprise.
//
// Lo que gasta sale de los límites de uso de su suscripción (los mismos que usa en
// claude.ai y Claude Code). Si se llega al límite, el caso queda NO EVALUADO y el
// reporte dice que se renueva en unas horas.
dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })

export const claudeConfig = {
    // sonnet (recomendado para el juez), opus (más preciso, gasta más límite) o haiku (más rápido)
    modelo: process.env.CLAUDE_MODELO || 'sonnet',
    // Opcional: low | medium | high. Vacío = el «Razonamiento del juez» del panel (JUEZ_RAZONAMIENTO).
    esfuerzo: process.env.CLAUDE_ESFUERZO || (['low', 'medium', 'high'].includes(process.env.JUEZ_RAZONAMIENTO ?? '') ? process.env.JUEZ_RAZONAMIENTO! : ''),
    // Comando de Claude Code (por si no está en el PATH, ponga la ruta completa a claude.exe).
    comando: process.env.CLAUDE_COMANDO || 'claude'
}
const TIEMPO_MAXIMO = Number(process.env.CLAUDE_TIMEOUT_MS) || 300_000

// Consumo de esta corrida (Claude Code informa los tokens; el costo es solo una
// estimación: con suscripción no se cobra por llamada).
export const consumoClaude = { llamadas: 0, tokensEntrada: 0, tokensSalida: 0 }
export const tokensClaude = () => consumoClaude.tokensEntrada + consumoClaude.tokensSalida

// Error de Claude con su tipo para la salud del juez (mismos tipos que con Groq):
//   clave   → Claude Code no está instalado o no tiene sesión iniciada / venció
//   429     → límite de uso de la suscripción o demasiadas solicitudes
//   timeout → no contestó a tiempo
//   5xx     → Claude sobrecargado o error del servidor
//   otro    → cualquier otra cosa
export type TipoErrorClaude = 'clave' | '429' | 'timeout' | '5xx' | 'otro'
export class ErrorClaude extends Error {
    tipo: TipoErrorClaude
    reintentable: boolean
    constructor(tipo: TipoErrorClaude, mensaje: string, reintentable = false) { super(mensaje); this.tipo = tipo; this.reintentable = reintentable }
}
export function clasificarErrorClaude(texto: string): ErrorClaude {
    const t = texto.replace(/\s+/g, ' ').trim()
    if (/hit your (session|weekly|opus|sonnet|fable) limit|usage limit|individual usage limit|spend limit|shared budget|credit balance/i.test(t))
        return new ErrorClaude('429', `Se llegó al límite de uso de su suscripción de Claude: ${t.slice(0, 200)}. Espere a que se renueve (Claude indica la hora) o elija «Juez: Groq» en el panel (JUEZ_PROVEEDOR=groq).`)
    if (/temporarily limiting|rate.?limit|\b429\b|too many requests/i.test(t))
        return new ErrorClaude('429', `Claude está limitando las solicitudes por ahora: ${t.slice(0, 200)}`, true)
    if (/not logged in|login expired|run \/login|authentication|invalid api key|\b401\b|\b403\b|oauth|sign in again/i.test(t))
        return new ErrorClaude('clave', `Claude Code no tiene una sesión válida: ${t.slice(0, 200)}. Abra una terminal, ejecute «claude auth login» (o «claude» y luego /login) con la cuenta de su suscripción.`)
    if (/overloaded|\b5\d\d\b|server error|internal error|api error|ECONNRESET|ENOTFOUND|EAI_AGAIN|network/i.test(t))
        return new ErrorClaude('5xx', `Claude no respondió bien (sobrecarga o error del servidor): ${t.slice(0, 200)}`, true)
    return new ErrorClaude('otro', t.slice(0, 300) || 'Claude Code terminó sin respuesta')
}

// El texto de instrucciones (SISTEMA del juez) va en un archivo temporal: así no hay
// problemas de largo ni de comillas en la línea de comandos de Windows.
const CARPETA = path.join(os.tmpdir(), 'geminis-qa-juez')
function archivoSistema(texto: string): string {
    fs.mkdirSync(CARPETA, { recursive: true })
    const ruta = path.join(CARPETA, `sistema-${crypto.createHash('sha1').update(texto).digest('hex').slice(0, 12)}.txt`)
    if (!fs.existsSync(ruta)) fs.writeFileSync(ruta, texto, 'utf8')
    return ruta
}

// En Windows, «claude» puede ser claude.exe (instalador oficial) o claude.cmd (npm).
// El .cmd solo se puede abrir con la consola: se reintenta así, con cada argumento entre comillas.
const comillas = (a: string) => `"${a.replace(/"/g, '\\"')}"`
function ejecutar(args: string[], entrada: string): Promise<{ codigo: number | null, salida: string, errores: string }> {
    const intentar = (conConsola: boolean) => new Promise<{ codigo: number | null, salida: string, errores: string }>((resolver, rechazar) => {
        // Se quitan las API keys del entorno: con ellas, `claude -p` las usaría en lugar de la suscripción.
        const entorno = { ...process.env }
        delete entorno.ANTHROPIC_API_KEY
        delete entorno.ANTHROPIC_AUTH_TOKEN
        const hijo = conConsola
            ? spawn([comillas(claudeConfig.comando), ...args.map(comillas)].join(' '), { shell: true, cwd: CARPETA, env: entorno, windowsHide: true })
            : spawn(claudeConfig.comando, args, { cwd: CARPETA, env: entorno, windowsHide: true })
        let salida = '', errores = '', terminado = false
        const reloj = setTimeout(() => {
            if (terminado) return
            terminado = true
            hijo.kill()
            rechazar(new ErrorClaude('timeout', `Claude no contestó en ${Math.round(TIEMPO_MAXIMO / 1000)} s (CLAUDE_TIMEOUT_MS).`, true))
        }, TIEMPO_MAXIMO)
        hijo.stdout.on('data', d => salida += d)
        hijo.stderr.on('data', d => errores += d)
        hijo.on('error', (e: any) => { if (terminado) return; terminado = true; clearTimeout(reloj); rechazar(e) })
        hijo.on('close', codigo => { if (terminado) return; terminado = true; clearTimeout(reloj); resolver({ codigo, salida, errores }) })
        hijo.stdin.on('error', () => { /* si Claude Code termina antes de leer todo, el error sale en «close» */ })
        hijo.stdin.end(entrada, 'utf8')
    })
    fs.mkdirSync(CARPETA, { recursive: true })   // carpeta vacía: Claude Code no carga el CLAUDE.md del proyecto
    return intentar(false).catch((e: any) => {
        if (process.platform === 'win32' && (e?.code === 'ENOENT' || e?.code === 'EINVAL')) return intentar(true)
        throw e
    }).catch((e: any) => {
        if (e instanceof ErrorClaude) throw e
        if (e?.code === 'ENOENT' || e?.code === 'EINVAL')
            throw new ErrorClaude('clave', `No se encontró Claude Code («${claudeConfig.comando}»). Instálelo (https://code.claude.com/docs/en/setup), ejecute «claude» una vez para iniciar sesión, o ponga la ruta de claude.exe en CLAUDE_COMANDO.`)
        throw new ErrorClaude('otro', String(e?.message ?? e))
    })
}

// ¿Está Claude Code instalado y con sesión? `claude auth status` termina con código 0 si hay
// sesión iniciada. Devuelve null si está listo, o el motivo si no. Se revisa una vez por corrida.
let sesion: Promise<string | null> | null = null
export function sesionClaude(): Promise<string | null> {
    sesion ??= ejecutar(['auth', 'status'], '').then(r => {
        if (r.codigo === 0) return null
        const texto = `${r.errores} ${r.salida}`.trim()
        // Versiones viejas de Claude Code no tienen «auth status»: se pide actualizar.
        if (/unknown command|unknown option|did you mean|not a valid command/i.test(texto))
            return 'Esta versión de Claude Code no puede revisar la sesión («claude auth status»). Actualícela con «claude update».'
        return 'Claude Code no tiene una sesión iniciada en esta computadora. Abra una terminal, ejecute «claude auth login» (o «claude» y luego /login) con la cuenta de su suscripción.'
    }, (e: any) => e instanceof ErrorClaude ? e.message : String(e?.message ?? e))
    return sesion
}

// ¿Está Claude Code instalado? Se revisa una sola vez por corrida.
let revision: Promise<string> | null = null
export function versionClaude(): Promise<string> {
    revision ??= ejecutar(['--version'], '').then(r => {
        if (r.codigo !== 0) throw clasificarErrorClaude(`${r.errores} ${r.salida}`)
        return r.salida.trim()
    })
    return revision
}

// Manda el prompt (por la entrada estándar) con las instrucciones del juez como
// system prompt y devuelve el texto de la respuesta. Sin herramientas, sin MCP,
// sin guardar la sesión: Claude solo lee y contesta.
export async function preguntarAClaude(prompt: string, opciones: { sistema?: string } = {}): Promise<string> {
    await versionClaude()
    const args = ['-p', '--output-format', 'json', '--model', claudeConfig.modelo,
        '--tools', '', '--strict-mcp-config', '--no-session-persistence', '--max-turns', '2',
        ...(opciones.sistema ? ['--system-prompt-file', archivoSistema(opciones.sistema)] : []),
        ...(claudeConfig.esfuerzo ? ['--effort', claudeConfig.esfuerzo] : [])]
    const MAX_INTENTOS = 4
    for (let intento = 1; intento <= MAX_INTENTOS; intento++) {
        try {
            const r = await ejecutar(args, prompt)
            let datos: any = null
            try { datos = JSON.parse(r.salida.trim().split('\n').filter(Boolean).pop() ?? '') } catch { /* no fue JSON */ }
            if (!datos) throw clasificarErrorClaude(`${r.errores} ${r.salida}`.trim() || `Claude Code terminó con código ${r.codigo}`)
            if (datos.is_error || datos.subtype !== 'success') throw clasificarErrorClaude(`${datos.result ?? ''} ${datos.subtype !== 'success' ? datos.subtype ?? '' : ''} ${r.errores}`)
            consumoClaude.llamadas++
            const u = datos.usage ?? {}
            consumoClaude.tokensEntrada += (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
            consumoClaude.tokensSalida += u.output_tokens ?? 0
            const texto = String(datos.result ?? '').trim()
            if (!texto) throw new ErrorClaude('otro', 'Claude no devolvió texto')
            return texto
        } catch (e: any) {
            const error = e instanceof ErrorClaude ? e : new ErrorClaude('otro', String(e?.message ?? e))
            if (!error.reintentable || intento === MAX_INTENTOS) throw error
            const espera = 5_000 * 2 ** (intento - 1) + Math.floor(Math.random() * 1_000)
            console.log(`  ⏳ ${error.tipo === '429' ? 'Claude limita solicitudes' : error.tipo === 'timeout' ? 'Claude no contestó a tiempo' : 'Claude sobrecargado'}: reintento en ${Math.round(espera / 1000)} s (${intento}/${MAX_INTENTOS - 1})`)
            await new Promise(res => setTimeout(res, espera))
        }
    }
    throw new ErrorClaude('otro', 'Claude no respondió tras varios reintentos')
}
