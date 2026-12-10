import { spawnSync } from 'child_process'
import path from 'path'

// Antes de cada ejecución de Playwright: si el juez compara contra la ficha
// (JUEZ_FUENTE=caso o agente), actualiza las páginas oficiales que tengan más de
// FUENTES_WEB_HORAS horas (24 por defecto). Si un sitio no responde, la ejecución
// sigue con la copia anterior: nunca detiene las pruebas.
export default function fuentesWebGlobal() {
    const modo = (process.env.JUEZ_FUENTE || '').trim().toLowerCase()
    if (modo !== 'caso' && modo !== 'agente') return
    if (process.env.FUENTES_WEB === 'no') return
    const raiz = path.resolve(__dirname, '..', '..')
    const r = spawnSync(process.execPath, [path.join(raiz, 'scripts', 'fuentes-web.mts'), '--si-vencido'], { cwd: raiz, env: process.env, stdio: 'inherit', timeout: 4 * 60_000 })
    if (r.error || r.status) console.log('⚠️  No se pudieron actualizar todas las páginas oficiales del juez; se usan las copias anteriores.')
}
