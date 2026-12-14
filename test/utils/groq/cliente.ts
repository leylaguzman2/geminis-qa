import Groq from 'groq-sdk'
import dotenv from 'dotenv'
import path from 'path'

// Cliente único de Groq para todo el proyecto: lo usarán el juez (califica la
// conversación) y, más adelante, el usuario simulado. Mismo patrón que
// portalMarn (test/utils/groq/client.ts), pero aquí el reintento queda en una
// sola función para que el juez y el usuario simulado no lo repitan.
// La key vive en .env.local (nunca en el código): cada persona usa la suya.
dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })

export const groqConfig = {
    apiKey: process.env.GROQ_API_KEY || '',
    model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b'
}

// Sin key no se puede calificar: las pruebas siguen corriendo con las reglas
// fijas y el reporte dice que el juez no participó (no es error del agente).
export const hayGroq = () => !!groqConfig.apiKey

// Tiempo máximo por llamada (GROQ_TIMEOUT_MS en .env.local, por defecto 120 s):
// con razonamiento 'high' el juez puede tardar, pero no debe colgar la prueba.
const TIEMPO_MAXIMO = Number(process.env.GROQ_TIMEOUT_MS) || 120_000

let cliente: Groq | null = null
function obtenerCliente(): Groq {
    // maxRetries 0: los reintentos los hace preguntarAGroq (con espera creciente y aviso en consola).
    if (!cliente) cliente = new Groq({ apiKey: groqConfig.apiKey, timeout: TIEMPO_MAXIMO, maxRetries: 0 })
    return cliente
}

// Clasifica un error de Groq para la salud del juez (Matriz del juez, sección C):
//   clave   → GROQ_API_KEY inválida o sin permiso (401/403): no sirve reintentar
//   429     → límite de solicitudes o de tokens por minuto
//   timeout → Groq no contestó a tiempo
//   5xx     → error del servidor de Groq
//   json    → contestó, pero no con el JSON pedido (lo marca el juez)
export type TipoErrorGroq = 'clave' | '429' | 'timeout' | '5xx' | 'json' | 'otro'
export function clasificarErrorGroq(error: any): TipoErrorGroq {
    const estado = Number(error?.status)
    const texto = `${error?.name ?? ''} ${error?.message ?? error ?? ''}`
    if (estado === 401 || estado === 403 || /invalid_api_key|invalid api key|unauthori[sz]ed/i.test(texto)) return 'clave'
    if (estado === 429 || /rate.?limit|too many requests/i.test(texto)) return '429'
    if (/timeout|timed out|ETIMEDOUT|AbortError|aborted/i.test(texto)) return 'timeout'
    if (estado >= 500 || /ECONNRESET|socket hang up|EAI_AGAIN|ENOTFOUND|connection error/i.test(texto)) return '5xx'
    if (/json|esquema|nota inválida/i.test(texto)) return 'json'
    return 'otro'
}

// Cuota DIARIA de Groq agotada (tokens o solicitudes por día, «TPD»/«RPD»). No es el límite por
// minuto: reintentar no sirve. Devuelve cuánto falta según Groq («14 min 54 s») o undefined.
export function cuotaDiariaAgotada(error: any): string | undefined {
    const texto = `${error?.message ?? ''} ${JSON.stringify(error?.error ?? '')}`
    if (Number(error?.status) !== 429 && !/rate.?limit/i.test(texto)) return undefined
    if (!/per day|\(TPD\)|\(RPD\)/i.test(texto)) return undefined
    const m = texto.match(/try again in ((?:\d+h)?(?:\d+m)?(?:[\d.]+s)?)/i)?.[1] ?? ''
    const [h, mi, s] = [/(\d+)h/, /(\d+)m/, /([\d.]+)s/].map(r => Number(m.match(r)?.[1] ?? 0))
    const partes = [h ? `${h} h` : '', mi ? `${mi} min` : '', !h && s ? `${Math.ceil(s)} s` : ''].filter(Boolean)
    return partes.join(' ') || 'unos minutos'
}
// Si ya se agotó en esta corrida, los casos siguientes no vuelven a llamar a Groq.
let cuotaAgotada: { hasta: number, espera: string } | undefined

// Consumo acumulado de Groq en esta corrida (tokens reales que informa la API).
// El smoke de conversación continua lo usa para reportar cuánto gastó el juez
// (y el usuario simulado) por pregunta y en total.
export const consumoGroq = { llamadas: 0, tokensEntrada: 0, tokensSalida: 0 }
export const tokensGroq = () => consumoGroq.tokensEntrada + consumoGroq.tokensSalida

// Manda un prompt y devuelve el texto. temperature 0 para el juez: la misma
// conversación debe recibir (casi) la misma nota en cada ejecución.
// json: pide a Groq que conteste SOLO un objeto JSON (más fácil de leer en código).
// razonamiento: cuánto «piensa» el modelo antes de contestar. Solo lo aceptan
// los modelos de razonamiento (gpt-oss); con otros modelos se ignora. El juez
// usa 'high' (JUEZ_RAZONAMIENTO en .env.local) para revisar lógica y cálculos.
export type Razonamiento = 'low' | 'medium' | 'high'
const aceptaRazonamiento = () => /gpt-oss/i.test(groqConfig.model)

// Groq valida el JSON que genera el modelo (response_format json_object). Si el
// modelo se equivoca en un carácter (p. ej. abre un «{» de más entre dos claves),
// Groq responde 400 json_validate_failed pero manda lo generado en
// failed_generation. Se intenta reparar ese texto; si no se puede, se reintenta.
function generacionFallida(error: any): string | undefined {
    const directo = error?.error?.error?.failed_generation ?? error?.error?.failed_generation
    if (typeof directo === 'string') return directo
    const texto = String(error?.message ?? '')
    const i = texto.indexOf('{')
    if (i < 0) return undefined
    try { return JSON.parse(texto.slice(i))?.error?.failed_generation } catch { return undefined }
}
const esJsonFallido = (error: any) => Number(error?.status) === 400 && /json_validate_failed|Failed to generate JSON/i.test(`${error?.message ?? ''} ${JSON.stringify(error?.error ?? '')}`)

// Arreglos mínimos y seguros: solo se acepta el resultado si queda un objeto JSON válido.
export function repararJson(texto: string): string | undefined {
    const valido = (t: string) => { try { const v = JSON.parse(t); return v && typeof v === 'object' && !Array.isArray(v) } catch { return false } }
    // Llaves sobrantes o faltantes al final, contando solo fuera de las cadenas.
    const balancear = (t: string) => {
        let abiertas = 0, enCadena = false, escape = false
        for (const c of t) {
            if (escape) { escape = false; continue }
            if (c === '\\') { escape = enCadena; continue }
            if (c === '"') enCadena = !enCadena
            else if (!enCadena && c === '{') abiertas++
            else if (!enCadena && c === '}') abiertas--
        }
        let r = t.trim()
        while (abiertas < 0 && r.endsWith('}')) { r = r.slice(0, -1).trimEnd(); abiertas++ }
        return abiertas > 0 ? r + '}'.repeat(abiertas) : r
    }
    // «…},{"clave":…» DENTRO de un objeto (no de una lista): ese «{» sobra, y
    // también la «}» que lo cierra. Se recorre llevando qué está abierto.
    const quitarLlaveSobrante = (t: string) => {
        const pila: string[] = []
        let salida = '', enCadena = false, escape = false, ultimo = '', penultimo = ''
        for (const c of t) {
            if (enCadena) {
                salida += c
                if (escape) escape = false
                else if (c === '\\') escape = true
                else if (c === '"') enCadena = false
                continue
            }
            if (c === '"') { enCadena = true; salida += c }
            else if (c === '{') {
                if (pila[pila.length - 1] === '{' && ultimo === ',' && penultimo === '}') { pila.push('x'); continue }
                pila.push('{'); salida += c
            } else if (c === '[') { pila.push('['); salida += c }
            else if (c === '}' || c === ']') { if (pila.pop() !== 'x') salida += c }
            else salida += c
            if (!/\s/.test(c)) { penultimo = ultimo; ultimo = c }
        }
        return salida
    }
    const base = texto.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')
    const candidatos = [
        base,
        quitarLlaveSobrante(base),
        // comas sobrantes antes de cerrar
        balancear(base.replace(/,\s*([}\]])/g, '$1')),
        balancear(base)
    ]
    return candidatos.find(valido)
}

export async function preguntarAGroq(prompt: string, opciones: { json?: boolean, temperatura?: number, razonamiento?: Razonamiento, sistema?: string } = {}): Promise<string> {
    // Se reintenta lo pasajero (límite 429, error 5xx, tiempo agotado) con
    // espera creciente: 3 s, 6 s, 12 s, 24 s (+ un poco al azar para no chocar
    // con otra llamada). Una clave inválida no se reintenta: no se arregla sola.
    const MAX_REINTENTOS = 5
    if (cuotaAgotada && Date.now() < cuotaAgotada.hasta)
        throw Object.assign(new Error(`Rate limit: se acabó la cuota diaria de Groq (tokens por día). Vuelva a intentar en ${cuotaAgotada.espera}.`), { status: 429 })
    for (let intento = 1; intento <= MAX_REINTENTOS; intento++) {
        try {
            const respuesta = await obtenerCliente().chat.completions.create({
                model: groqConfig.model,
                temperature: opciones.temperatura ?? 0,
                messages: [
                    ...(opciones.sistema ? [{ role: 'system' as const, content: opciones.sistema }] : []),
                    { role: 'user' as const, content: prompt }
                ],
                ...(opciones.json ? { response_format: { type: 'json_object' as const } } : {}),
                ...(opciones.razonamiento && aceptaRazonamiento() ? { reasoning_effort: opciones.razonamiento, max_completion_tokens: 16_000 } : {})
            })
            consumoGroq.llamadas++
            consumoGroq.tokensEntrada += respuesta.usage?.prompt_tokens ?? 0
            consumoGroq.tokensSalida += respuesta.usage?.completion_tokens ?? 0
            const texto = respuesta.choices[0]?.message?.content?.trim()
            if (!texto) throw new Error('Groq no devolvió texto (json: respuesta vacía)')
            return texto
        } catch (error: any) {
            if (opciones.json && esJsonFallido(error)) {
                const generado = generacionFallida(error)
                const reparado = generado ? repararJson(generado) : undefined
                if (reparado) {
                    consumoGroq.llamadas++
                    console.log('  🔧 Groq rechazó el JSON del juez por un error de formato; se reparó y se usa tal cual (mismo contenido).')
                    return reparado
                }
                if (intento < 3) {
                    console.log(`  ⏳ El juez devolvió un JSON con error de formato: se le vuelve a pedir (${intento}/2)`)
                    continue
                }
            }
            const faltaCuota = cuotaDiariaAgotada(error)
            if (faltaCuota) {
                // Reintentar no sirve: se avisa una vez y los demás casos de la corrida no llaman a Groq.
                if (!cuotaAgotada) console.log(`  ⛔ Se acabó la cuota diaria de Groq (tokens por día). Groq dice que vuelva a intentar en ${faltaCuota}. Los casos que faltan quedan NO EVALUADO.`)
                cuotaAgotada = { hasta: Date.now() + 5 * 60_000, espera: faltaCuota }
                throw Object.assign(new Error(`Rate limit: se acabó la cuota diaria de Groq (tokens por día). Vuelva a intentar en ${faltaCuota}.`), { status: 429 })
            }
            const tipo = clasificarErrorGroq(error)
            const pasajero = tipo === '429' || tipo === '5xx' || tipo === 'timeout'
            if (!pasajero || intento === MAX_REINTENTOS) throw error
            const espera = 3_000 * 2 ** (intento - 1) + Math.floor(Math.random() * 1_000)
            const motivo = tipo === '429' ? 'límite de Groq (tokens/minuto)' : tipo === 'timeout' ? 'Groq no contestó a tiempo' : 'error del servidor de Groq'
            console.log(`  ⏳ ${motivo}: reintento en ${Math.round(espera / 1000)} s (${intento}/${MAX_REINTENTOS - 1})`)
            await new Promise(r => setTimeout(r, espera))
        }
    }
    throw new Error('Groq no respondió tras varios reintentos')
}
