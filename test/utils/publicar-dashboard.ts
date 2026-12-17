import fs from 'fs'
import path from 'path'

// Publica los resultados para el dashboard «Resultados de QA · Agentes MINEC».
//
// El dashboard vive en la nube y no puede leer esta PC. Por eso, con
// «npm run dashboard», se escribe una copia resumida de historial.json en la carpeta
// DASHBOARD_CARPETA (.env.local), que debe ser una carpeta de Google Drive
// para escritorio, por ejemplo:  DASHBOARD_CARPETA=G:\Mi unidad\QA MINEC
// Drive la sube sola y el dashboard la lee al abrirse o con «Actualizar».
//
// Solo se publica lo que muestra el dashboard: caso, estado, nota y el resumen
// del juez. No viaja la evidencia (capturas, Word, PDF) ni ningún secreto.
// Sin DASHBOARD_CARPETA no hace nada.

export const ARCHIVO_DASHBOARD = 'qa-minec-dashboard.json'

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

export function filasDashboard(historial: Entrada[]) {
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
export function publicarDashboard(historial: Entrada[]): string | null {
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
