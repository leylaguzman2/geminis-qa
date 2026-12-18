import fs from 'fs'
import path from 'path'
import { NOMBRE_RESULTADO } from './revision-qa.mts'

// Revisión de QA → Jira (18 dic 2026).
//
// Cuando QA corrige a «Pasa» un caso que el juez dio CON ERROR y confirma en el panel:
//   1. Adjunta al Sub Test el PDF de la revisión (lleva la evidencia de la ejecución).
//   2. Pasa el Sub Test a PASADO siguiendo el flujo de Jira (FALLIDO / NO EJECUTADO / BLOQUEO /
//      NO APLICA → EN PROCESO → PASADO; si hay transición directa, la usa).
//   3. Agrega un comentario de QA con el motivo por el que pasó el escenario.
// Si el cambio de estado falla, el comentario igual se agrega y dice qué pasó.
// Credenciales en .env.local: JIRA_URL, JIRA_EMAIL, JIRA_API_TOKEN.

const JIRA_URL = () => (process.env.JIRA_URL || 'https://goes-org.atlassian.net').replace(/\/$/, '')
const DESTINO = 'PASADO'
const auth = () => {
    if (!process.env.JIRA_EMAIL || !process.env.JIRA_API_TOKEN) throw new Error('Faltan JIRA_EMAIL y/o JIRA_API_TOKEN en .env.local.')
    return `Basic ${Buffer.from(`${process.env.JIRA_EMAIL}:${process.env.JIRA_API_TOKEN}`).toString('base64')}`
}
export async function pedir(ruta: string, opciones: RequestInit = {}) {
    const r = await fetch(`${JIRA_URL()}${ruta}`, { ...opciones, headers: { Authorization: auth(), Accept: 'application/json', ...(opciones.headers as any ?? {}) } })
        .catch((e: any) => { throw new Error(`No se pudo conectar con Jira (${e?.cause?.code ?? e?.message ?? e}).`) })
    if (r.status === 401) throw new Error('Jira rechazó las credenciales (JIRA_EMAIL / JIRA_API_TOKEN).')
    if (!r.ok) throw new Error(`Jira respondió ${r.status}: ${(await r.text()).slice(0, 300)}`)
    const texto = await r.text()
    return texto ? JSON.parse(texto) : null
}
const normal = (t: string) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim()

async function leerSubTest(clave: string) {
    const d = await pedir(`/rest/api/3/issue/${clave}?fields=status,attachment`)
    return { estado: String(d?.fields?.status?.name ?? ''), adjuntos: (d?.fields?.attachment ?? []).map((a: any) => a.filename as string) }
}

// Igual que en adjuntar-evidencia-jira.mts: transición directa o, si no hay, pasando por EN PROCESO.
export async function pasarA(clave: string, destino: string): Promise<string[]> {
    const camino = [(await leerSubTest(clave)).estado]
    for (let paso = 0; paso < 4; paso++) {
        const actual = camino[camino.length - 1]
        if (normal(actual) === normal(destino)) return camino
        const transiciones: any[] = (await pedir(`/rest/api/3/issue/${clave}/transitions`))?.transitions ?? []
        const hacia = (t: any) => String(t.to?.name ?? t.name ?? '')
        const elegida = transiciones.find(t => normal(hacia(t)) === normal(destino))
            ?? transiciones.find(t => normal(hacia(t)) === 'EN PROCESO' && normal(actual) !== 'EN PROCESO')
        if (!elegida) throw new Error(`desde «${actual}» Jira no ofrece pasar a ${destino} ni a EN PROCESO (opciones: ${transiciones.map(hacia).join(', ') || 'ninguna'})`)
        await pedir(`/rest/api/3/issue/${clave}/transitions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ transition: { id: elegida.id } }) })
        camino.push(hacia(elegida))
    }
    throw new Error(`no se llegó a ${destino} después de 4 pasos (camino: ${camino.join(' → ')})`)
}

const dos = (n: number) => String(n).padStart(2, '0')
const fechaHora = (iso: string) => { const f = new Date(iso); return `${dos(f.getDate())}/${dos(f.getMonth() + 1)}/${f.getFullYear()} ${dos(f.getHours())}:${dos(f.getMinutes())}` }

export async function actualizarJiraPorRevision(o: { subtest: string, entrada: any, pdf: string }) {
    const { subtest, entrada: e, pdf } = o
    const r = e.revisionQA
    if (!r || r.resultado !== 'PASADO') throw new Error('Solo se actualiza Jira cuando QA corrige el resultado a «Pasa».')
    if (!/^[A-Z][A-Z0-9]*-\d+$/.test(subtest)) throw new Error('Este caso no tiene Sub Test de Jira.')
    const hecho: { subtest: string, camino: string[], adjunto: string, comentario: boolean, error: string, fecha: string } = { subtest, camino: [], adjunto: '', comentario: false, error: '', fecha: new Date().toISOString() }
    // 1. PDF de la revisión (con la evidencia). Si ya está con ese nombre, no se repite.
    const nombre = pdf ? path.basename(pdf) : ''
    if (pdf && fs.existsSync(pdf)) {
        if (!(await leerSubTest(subtest)).adjuntos.includes(nombre)) {
            const form = new FormData()
            form.append('file', new Blob([fs.readFileSync(pdf)], { type: 'application/pdf' }), nombre)
            await pedir(`/rest/api/3/issue/${subtest}/attachments`, { method: 'POST', headers: { 'X-Atlassian-Token': 'no-check' }, body: form })
        }
        hecho.adjunto = nombre
    }
    // 2. Estado → PASADO.
    try { hecho.camino = await pasarA(subtest, DESTINO) }
    catch (err: any) { hecho.error = `No se pudo pasar ${subtest} a ${DESTINO}: ${err.message}`.slice(0, 600) }
    // 3. Comentario de QA (formato wiki, API v2: [^archivo.pdf] muestra el adjunto).
    const lineas = [
        `*Revisión de QA · ${e.id} · escenario aprobado (${DESTINO})*`,
        `Agente: ${e.agente}`,
        `Ejecución revisada: ${fechaHora(e.fecha)}`,
        `Resultado validado por QA: ${NOMBRE_RESULTADO[r.resultado] ?? r.resultado}`,
        `*Motivo de QA:* ${r.motivo}`,
        `Revisado por: ${r.por} · ${fechaHora(r.fecha)}`,
        hecho.error ? hecho.error : hecho.camino.length > 1 ? `Estado del Sub Test: ${hecho.camino.join(' → ')}` : `Estado del Sub Test: ya estaba en ${DESTINO}`,
        hecho.adjunto ? `\n[^${hecho.adjunto}]` : ''
    ].filter(Boolean)
    await pedir(`/rest/api/2/issue/${subtest}/comment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: lineas.join('\n') }) })
    hecho.comentario = true
    return hecho
}

