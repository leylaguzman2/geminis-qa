// Archivo donde se guarda la sesión de Google tras el login manual (npm run auth).
// Contiene cookies de la cuenta: está en .gitignore, nunca se sube a git.
export const ARCHIVO_SESION = 'auth/sesion.json'

// Junto a la sesión se guarda de qué portal e instancia es (auth/sesion-info.json).
// Si se cambia de portal (BASE_URL) o de instancia (CID_APP), la sesión vieja
// ya no se reutiliza: npm run auth inicia sesión de cero en el portal nuevo.
export const ARCHIVO_INFO_SESION = 'auth/sesion-info.json'

// piloto-qa.geminisv.com solo es la puerta de entrada: tras los dos logins la app
// (Gemini Enterprise) vive en vertexaisearch.cloud.google. Cada entrada lleva a
// una instancia distinta (cid): piloto-qa → afc0f7ef-..., el piloto antiguo → 6629224b-...
export const CID_APP = process.env.CID_APP || 'afc0f7ef-89b5-416d-9a13-24078d5dc155'

// Página "Agentes" donde aparecen "Cree su SAS" y los demás agentes de la organización.
// No incluir "?csesidx=...": ese número es de una sesión concreta y caduca.
export const URL_AGENTES = process.env.AGENTES_URL ||
    `https://vertexaisearch.cloud.google/us/home/cid/${CID_APP}/r/agents`

export const HOST_APP = 'vertexaisearch.cloud.google'

// Entrada al portal (la de .env.local, BASE_URL).
export const ENTRADA = (process.env.BASE_URL || 'https://piloto-qa.geminisv.com').replace(/\/+$/, '')

// ¿La sesión guardada es de este portal y de esta instancia?
export function sesionEsDeEstePortal(leer: (ruta: string) => string | null): boolean {
    const texto = leer(ARCHIVO_INFO_SESION)
    if (!texto) return false
    try {
        const info = JSON.parse(texto)
        return info.cid === CID_APP && String(info.entrada || '').replace(/\/+$/, '') === ENTRADA
    } catch { return false }
}
