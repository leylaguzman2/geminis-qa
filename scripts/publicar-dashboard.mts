import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'

// npm run dashboard
// Publica historial.json para el dashboard cuando tú lo decides.
// Es la única forma de publicar, salvo que DASHBOARD_AUTO=1 en .env.local
// (entonces también se publica al terminar cada corrida).
//
// La conversión es la misma de test/utils/publicar-dashboard.ts, copiada aquí
// porque un script .mts no puede importar ese archivo en todas las versiones de
// Node. Si cambias una, cambia la otra.

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })

const ARCHIVO_DASHBOARD = 'qa-minec-dashboard.json'

interface Entrada {
    fecha: string, id: string, titulo: string, agente: string, categoria?: string,
    grupo?: string, severidad?: string, refSuite?: string, estado: string,
    errores?: string[], nota?: number, repeticiones?: string, juez?: string,
    // Matriz del juez (rúbrica v2). Las ejecuciones anteriores no la traen.
    matriz?: Record<string, any>
}

// Campos nuevos de la Matriz del juez (sección 6 del documento). Solo se
// agregan: los campos de siempre no cambian de nombre ni de significado, así
// que el dashboard actual sigue mostrando lo mismo. Sin matriz (ejecuciones
// anteriores a la rúbrica v2) van vacíos.
function camposMatriz(m?: Record<string, any>) {
    return {
        nivel: m?.nivel ?? 'respuesta',
        turno: m?.turno ?? null,
        corrida: m?.corrida ?? '',
        repeticion: m?.repeticion ?? null,
        juez: m?.juez ?? null,
        metricas: m?.metricas ?? null,
        bloqueantes: m?.bloqueantes ?? null,
        alucinaciones: m?.alucinaciones ?? [],
        evidencia: m?.evidencia ?? '',
        simulador: m?.simulador ?? null,
        por_repeticion: m?.por_repeticion ?? []
    }
}

const dos = (n: number) => String(n).padStart(2, '0')

// Fecha y hora local de la PC (El Salvador, UTC-6): "2026-11-27 17:56".
function fechaLocal(iso: string): { fecha: string, dia: string } {
    const f = new Date(iso)
    const dia = `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}`
    return { dia, fecha: `${dia} ${dos(f.getHours())}:${dos(f.getMinutes())}` }
}

function filasDashboard(historial: Entrada[]) {
    return historial.map((e) => {
        // refSuite de los casos de Jira: "Jira GOOG-289 · Excel QA-FIN-01 · Requiere validación de Producto"
        const ref = (e.refSuite ?? '').match(/^Jira (\S+)(?: · [^·]*)?(?: · (.*))?$/)
        const { fecha, dia } = fechaLocal(e.fecha)
        const detalle = (e.juez || (e.errores ?? []).join(' | ') || '').replace(/^Repetición \d+ · /, '').slice(0, 500)
        return {
            fecha, dia,
            caso: e.id,
            titulo: e.titulo,
            agente: e.agente,
            origen: ref ? 'Jira' : 'Suite propia',
            jira: ref?.[1] ?? '',
            estado_caso_jira: ref?.[2]?.trim() ?? '',
            grupo: e.grupo ?? '',
            severidad: e.severidad ?? '',
            critico: e.grupo === 'Nunca debe pasar' || e.severidad === 'Alta' ? 'Sí' : 'No',
            estado: e.estado,
            // Revisión de QA: si una persona corrigió el resultado del juez en el panel.
            corregido_por_qa: (e as any).revisionQA ? 'Sí' : 'No',
            estado_juez: (e as any).revisionQA?.estadoJuez ?? e.estado,
            motivo_qa: (e as any).revisionQA ? [(e as any).revisionQA.causaTexto, (e as any).revisionQA.motivo].filter(Boolean).join('. ') : '',
            revisado_por: (e as any).revisionQA?.por ?? '',
            nota: typeof e.nota === 'number' ? e.nota : null,
            detalle,
            repeticiones: e.repeticiones ?? '',
            ...camposMatriz(e.matriz)
        }
    })
}

// Devuelve la ruta escrita, o null si no hay carpeta configurada.
function publicarDashboard(historial: Entrada[]): string | null {
    const carpeta = (process.env.DASHBOARD_CARPETA || '').trim().replace(/^"|"$/g, '')
    if (!carpeta) return null
    if (!fs.existsSync(carpeta)) {
        console.log(`  ⚠️  Dashboard: no existe la carpeta ${carpeta} (DASHBOARD_CARPETA). ¿Está abierto Google Drive para escritorio?`)
        return null
    }
    const destino = path.join(carpeta, ARCHIVO_DASHBOARD)
    // Se escribe en un temporal y se reemplaza, para que Drive nunca suba un archivo a medias.
    const temporal = `${destino}.tmp`
    fs.writeFileSync(temporal, JSON.stringify(filasDashboard(historial)))
    fs.renameSync(temporal, destino)
    return destino
}

// ---------- Ejecución ----------

const historialRuta = path.join(path.resolve(process.env.RESULTADOS_DIR || 'resultados'), 'historial.json')
if (!fs.existsSync(historialRuta)) {
    console.log(`❌ No hay ejecuciones todavía (${historialRuta}). Corre primero los casos.`)
    process.exit(1)
}
if (!process.env.DASHBOARD_CARPETA) {
    console.log('❌ Falta DASHBOARD_CARPETA en .env.local, por ejemplo:')
    console.log('   DASHBOARD_CARPETA=G:\\Mi unidad\\QA MINEC')
    process.exit(1)
}
const historial = JSON.parse(fs.readFileSync(historialRuta, 'utf8'))
const destino = publicarDashboard(historial)
if (!destino) process.exit(1)
console.log(`✅ ${historial.length} ejecuciones publicadas en ${destino}`)
console.log('   Google Drive lo sube en unos segundos; luego pulsa «Actualizar» en el dashboard.')
