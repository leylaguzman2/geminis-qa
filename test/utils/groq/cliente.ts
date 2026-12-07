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

let cliente: Groq | null = null
function obtenerCliente(): Groq {
    if (!cliente) cliente = new Groq({ apiKey: groqConfig.apiKey })
    return cliente
}

// Consumo acumulado de Groq en esta corrida (tokens reales que informa la API).
// El smoke de conversación continua lo usa para reportar cuánto gastó el juez
// (y el usuario simulado) por pregunta y en total.
export const consumoGroq = { llamadas: 0, tokensEntrada: 0, tokensSalida: 0 }
export const tokensGroq = () => consumoGroq.tokensEntrada + consumoGroq.tokensSalida

// Manda un prompt y devuelve el texto. temperature 0 para el juez: la misma
// conversación debe recibir (casi) la misma nota en cada ejecución.
// json: pide a Groq que conteste SOLO un objeto JSON (más fácil de leer en código).
export async function preguntarAGroq(prompt: string, opciones: { json?: boolean, temperatura?: number } = {}): Promise<string> {
    // El límite gratuito de Groq es de tokens por minuto (ventana móvil): un
    // error 429 se resuelve esperando unos segundos, no es un cupo agotado.
    const MAX_REINTENTOS = 5
    for (let intento = 1; intento <= MAX_REINTENTOS; intento++) {
        try {
            const respuesta = await obtenerCliente().chat.completions.create({
                model: groqConfig.model,
                temperature: opciones.temperatura ?? 0,
                messages: [{ role: 'user', content: prompt }],
                ...(opciones.json ? { response_format: { type: 'json_object' as const } } : {})
            })
            consumoGroq.llamadas++
            consumoGroq.tokensEntrada += respuesta.usage?.prompt_tokens ?? 0
            consumoGroq.tokensSalida += respuesta.usage?.completion_tokens ?? 0
            const texto = respuesta.choices[0]?.message?.content?.trim()
            if (!texto) throw new Error('Groq no devolvió texto')
            return texto
        } catch (error: any) {
            const esLimite = error?.status === 429 || /rate_limit/.test(String(error?.message))
            if (!esLimite || intento === MAX_REINTENTOS) throw error
            const espera = 3_000 * intento   // 3 s, 6 s, 9 s, 12 s
            console.log(`  ⏳ Límite de Groq (tokens/minuto): reintento en ${espera / 1000} s (${intento}/${MAX_REINTENTOS})`)
            await new Promise(r => setTimeout(r, espera))
        }
    }
    throw new Error('Groq no respondió tras varios reintentos por límite de uso')
}
