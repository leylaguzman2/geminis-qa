import type { ErrorJuez } from '../Casos de prueba/tipos'
import { ErrorClaude, claudeConfig, preguntarAClaude, sesionClaude, tokensClaude } from './claude/cliente'
import { type Razonamiento, clasificarErrorGroq, groqConfig, hayGroq, preguntarAGroq, tokensGroq } from './groq/cliente'

// Quién califica los casos (JUEZ_PROVEEDOR en .env.local, o el selector «Juez» del panel):
//   auto (por defecto) → Claude si esta computadora tiene Claude Code con sesión iniciada;
//                        si no, Groq. Así, quien no tiene cuenta de Claude sigue con Groq
//                        sin configurar nada.
//   claude             → siempre Claude con la SUSCRIPCIÓN, a través de Claude Code (`claude -p`).
//                        Si no hay sesión, el caso queda NO EVALUADO con el motivo.
//   groq               → como antes: Groq con GROQ_API_KEY.
// Las instrucciones del juez (SISTEMA, rúbrica v3, formato JSON) son las mismas con los dos.
export type ProveedorJuez = 'claude' | 'groq'
const PEDIDO = (['claude', 'groq', 'auto'] as const).find(p => p === (process.env.JUEZ_PROVEEDOR ?? '').trim().toLowerCase()) ?? 'auto'

// Se decide una vez por corrida (y por proceso de Playwright).
let decision: Promise<{ proveedor: ProveedorJuez, nota: string }> | null = null
export function decidirJuez(): Promise<{ proveedor: ProveedorJuez, nota: string }> {
    decision ??= (async () => {
        if (PEDIDO === 'groq') return { proveedor: 'groq' as const, nota: '' }
        if (PEDIDO === 'claude') return { proveedor: 'claude' as const, nota: '' }
        const motivo = await sesionClaude()
        if (!motivo) return { proveedor: 'claude' as const, nota: 'automático: Claude Code con sesión en esta computadora' }
        const nota = `automático: ${motivo.replace(/\s*Abra una terminal.*$/, '')} Se usa Groq.`
        console.log(`  ℹ️  Juez ${nota}`)
        return { proveedor: 'groq' as const, nota }
    })()
    return decision
}

// Nombre que sale en el reporte: «Claude sonnet (suscripción)» o «openai/gpt-oss-120b (Groq)».
export const nombreJuez = (p: ProveedorJuez) => p === 'claude' ? `Claude ${claudeConfig.modelo} (suscripción)` : `${groqConfig.model} (Groq)`

// ¿Se puede calificar? Devuelve el motivo si no.
export async function juezDisponible(p: ProveedorJuez): Promise<string | null> {
    if (p === 'groq') return hayGroq() ? null : 'Falta GROQ_API_KEY en .env.local: el caso queda NO EVALUADO (las reglas fijas solas no bastan).'
    const motivo = await sesionClaude()
    return motivo ? `${motivo} El caso queda NO EVALUADO (o use JUEZ_PROVEEDOR=groq).` : null
}

export const tokensJuez = (p: ProveedorJuez) => p === 'claude' ? tokensClaude() : tokensGroq()

export function preguntarAlJuez(p: ProveedorJuez, prompt: string, opciones: { sistema: string, razonamiento: Razonamiento }): Promise<string> {
    if (p === 'claude') return preguntarAClaude(prompt, { sistema: opciones.sistema })
    return preguntarAGroq(prompt, { sistema: opciones.sistema, json: true, temperatura: 0, razonamiento: opciones.razonamiento })
}

export function clasificarErrorJuez(e: any): ErrorJuez {
    if (e instanceof ErrorClaude) return e.tipo
    return clasificarErrorGroq(e)
}

// Texto de cada tipo de error, según quién es el juez.
export const textoErrorJuez = (p: ProveedorJuez): Record<ErrorJuez, string> => p === 'claude'
    ? { clave: 'Claude Code no está instalado o no tiene sesión iniciada', '429': 'límite de uso de la suscripción de Claude', timeout: 'Claude no contestó a tiempo', json: 'el juez no devolvió el JSON pedido', '5xx': 'Claude sobrecargado o error del servidor', otro: 'error inesperado' }
    : { clave: 'clave de Groq inválida', '429': 'límite de solicitudes de Groq', timeout: 'Groq no contestó a tiempo', json: 'el juez no devolvió el JSON pedido', '5xx': 'error del servidor de Groq', otro: 'error inesperado' }
