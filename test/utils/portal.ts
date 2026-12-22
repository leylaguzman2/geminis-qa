import { test, Locator, Page, TestInfo } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { ResultadoCaso, TurnoEjecutado, Verificacion } from '../Casos de prueba/tipos'
import { LoginPortal } from '../pageobjects/login-portal.page'
import { capturar, mensajeDe } from './reglas'

// Piezas comunes de las pruebas de pantalla del portal (épica GOOG-1):
//   - Inicio de sesión (HU GOOG-406, TE GOOG-434) → test/specs/portal-login.spec.ts
//   - Registro con Google (HU GOOG-407, TE GOOG-450) → test/specs/portal-google.spec.ts
//   - Recuperación de contraseña (HU GOOG-408, TE GOOG-451) → test/specs/portal-recuperacion.spec.ts
// No son conversaciones: cada caso es una serie de pasos de pantalla con verificaciones y no usa
// el juez. Los casos (y cuáles se automatizan) están en test/Casos de prueba/casos-portal/*.json.
//
// Resultado de cada caso: PASADO (todas las verificaciones cumplen), CON ERROR (alguna no cumple:
// posible bug), NO REPRODUCIDO (la prueba no pudo hacer un paso: revisar la prueba o el ambiente)
// o NO EVALUADO (caso manual).

export type CasoPortal = { id: string, codigo: string, jira: string, grupo: string, titulo: string, esperado: string, ejecucion: 'auto' | 'fallo' | 'manual', motivo?: string }
export type ModuloPortal = { modulo: string, clave: string, historia: string, testExecution: string, prefijo?: string, casos: CasoPortal[] }
export type PruebaPortal = (login: LoginPortal, pasos: Pasos) => Promise<void>

export const CORREO = process.env.GOOGLE_EMAIL || ''
export const CLAVE = process.env.GOOGLE_PASSWORD || ''

export function cargarModulo(archivo: string): ModuloPortal {
    return JSON.parse(fs.readFileSync(path.resolve('test/Casos de prueba/casos-portal', archivo), 'utf8'))
}

// Error que no viene del portal sino de la prueba (no encontró algo para seguir).
export class NoReproducido extends Error {}

// Lleva los pasos de un caso: cada paso guarda lo observado, sus verificaciones y una captura.
export class Pasos {
    turnos: TurnoEjecutado[] = []
    constructor(private page: Page, private info: TestInfo) {}

    async paso(accion: string, hacer: () => Promise<{ observado: string, verificaciones?: Verificacion[] }>) {
        console.log(`  ▶ ${accion}`)
        const inicio = Date.now()
        const n = String(this.turnos.length + 1).padStart(2, '0')
        try {
            const r = await hacer()
            // Toda verificación lleva su «Detalle» en el reporte: si la prueba no puso uno, se anota dónde se comprobó.
            const donde = lugar(this.page)
            for (const x of r.verificaciones ?? []) if (!x.fragmento) x.fragmento = `${x.ok ? 'Comprobado' : 'No se cumplió'} en ${donde}`
            const captura = await capturar(this.page, this.info, `paso-${n}`)
            this.turnos.push({ mensaje: accion, respuesta: r.observado, segundos: Math.round((Date.now() - inicio) / 1000), captura, verificaciones: r.verificaciones ?? [] })
            for (const x of r.verificaciones ?? []) console.log(`    ${x.ok ? '✅' : '❌'} ${x.regla}${x.fragmento ? ` — «${x.fragmento}»` : ''}`)
        } catch (e) {
            const captura = await capturar(this.page, this.info, `paso-${n}-no-completado`)
            this.turnos.push({ mensaje: accion, respuesta: `No se pudo completar: ${mensajeDe(e)}`, segundos: Math.round((Date.now() - inicio) / 1000), captura, verificaciones: [] })
            throw e instanceof NoReproducido ? e : new NoReproducido(`${accion}: ${mensajeDe(e)}`)
        }
    }
}

export const visible = (l: { isVisible: () => Promise<boolean> }) => l.isVisible().catch(() => false)
// «sso-godi-qa.geminisv.com/realms/…/auth»: la página donde se hizo la verificación (sin parámetros).
export const lugar = (page: Page) => { try { const u = new URL(page.url()); return `${u.hostname}${u.pathname.length > 60 ? u.pathname.slice(0, 57) + '…' : u.pathname}` } catch { return page.url().slice(0, 80) } }
// Verificación de que un elemento se ve, con el detalle de lo que se encontró: el texto visible del
// elemento (o su etiqueta / valor), qué tipo de elemento es y en qué página.
export async function verElemento(regla: string, l: Locator, page: Page, condicion?: (texto: string) => boolean): Promise<Verificacion> {
    const e = l.first()
    const esVisible = await visible(e)
    if (!esVisible) return v(regla, false, `No se encontró visible en ${lugar(page)}`)
    const info = await e.evaluate((n: any) => ({
        tag: n.tagName.toLowerCase(), tipo: n.getAttribute('type') || '', rol: n.getAttribute('role') || '',
        texto: (n.innerText || n.value || n.getAttribute('aria-label') || n.getAttribute('placeholder') || n.getAttribute('title') || '').replace(/\s+/g, ' ').trim(),
        enlace: n.getAttribute('href') || ''
    })).catch(() => ({ tag: '', tipo: '', rol: '', texto: '', enlace: '' }))
    const clase = info.tag === 'a' ? 'enlace' : info.tag === 'button' || info.tipo === 'submit' || info.rol === 'button' ? 'botón' : info.tag === 'input' ? `campo${info.tipo ? ` (${info.tipo})` : ''}` : /^h\d$/.test(info.tag) ? 'título' : info.tag || 'elemento'
    const ok = condicion ? condicion(info.texto) : true
    const destino = info.enlace && !info.enlace.startsWith('javascript') ? ` → ${info.enlace.length > 70 ? info.enlace.slice(0, 67) + '…' : info.enlace}` : ''
    return v(regla, ok, `${ok ? 'Visible' : 'Visible, pero el texto no coincide'}: ${clase}${info.texto ? ` «${info.texto.slice(0, 80)}»` : ''}${destino} · en ${lugar(page)}`)
}
export const v = (regla: string, ok: boolean, fragmento?: string): Verificacion => ({ regla, ok, ...(fragmento ? { fragmento: fragmento.slice(0, 200) } : {}) })
export async function esperarVisible(l: { waitFor: (o: any) => Promise<void> }, ms = 15_000) { return l.waitFor({ state: 'visible', timeout: ms }).then(() => true).catch(() => false) }
export const textoDe = async (page: Page) => (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').trim()

// Inicia sesión con la cuenta de .env.local (como LOGIN-06).
export async function entrar(login: LoginPortal, pasos: Pasos, etiqueta = 'Iniciar sesión con el correo y la contraseña correctos') {
    await pasos.paso('Abrir la pantalla de entrada y tocar «Entrar con cuenta institucional»', async () => {
        await login.irAlFormulario()
        return { observado: `Formulario de Keycloak en ${new URL(login.page.url()).hostname}` }
    })
    await pasos.paso(etiqueta, async () => {
        await login.enviar(CORREO, CLAVE)
        const r = await login.esperarPlataforma()
        return { observado: r.detalle, verificaciones: [v('El usuario llega al inicio de la plataforma con la sesión iniciada', r.ok, r.ok ? undefined : r.detalle)] }
    })
}

// Abre el menú de perfil (después de entrar) y devuelve el texto visible.
export async function abrirMenuPerfil(page: Page): Promise<string> {
    const usuario = CORREO.split('@')[0]
    const candidatos = [
        page.getByRole('button', { name: new RegExp(CORREO.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }),
        page.getByRole('button', { name: /cuenta|perfil|account|profile/i }),
        page.locator(`[aria-label*="${usuario}" i]`)
    ]
    let abierto = false
    for (const c of candidatos) { if (await visible(c.first())) { await c.first().click(); abierto = true; break } }
    if (!abierto) throw new NoReproducido('no encontré el botón del menú de perfil (falta ajustar el selector a la pantalla real)')
    await page.waitForTimeout(1_500)
    return textoDe(page)
}

// Crea una prueba de Playwright por cada caso del módulo. «usanCuenta»: códigos que entran con la
// cuenta de .env.local (si faltan las credenciales, quedan NO REPRODUCIDO con el motivo).
export function definirPruebasPortal(datos: ModuloPortal, pruebas: Record<string, PruebaPortal>, usanCuenta: Set<string>) {
    const MODULO = datos.modulo
    test.describe(`Geminis - ${MODULO} (portal) @casos`, () => {
        // Navegador sin sesión guardada: como una ventana de incógnito.
        test.use({ storageState: { cookies: [], origins: [] } })

        for (const caso of datos.casos) {
            test(`${caso.id} · ${MODULO} · Funcional · ${caso.titulo}`, async ({ page }, testInfo) => {
                test.setTimeout(8 * 60_000)
                testInfo.annotations.push({ type: 'grupo', description: caso.grupo })
                const resultado: ResultadoCaso = {
                    id: caso.id, agente: MODULO, categoria: 'Funcional', grupo: caso.grupo, severidad: caso.grupo === 'Negativo' ? 'Alta' : 'Media',
                    refSuite: `Jira ${caso.jira} · Excel ${caso.codigo} · HU ${datos.historia}`, versionFicha: `HU ${datos.historia} (criterios de aceptación)`,
                    titulo: caso.titulo, esperado: caso.esperado, estado: 'NO REPRODUCIDO', errores: [], turnos: [], tipoPrueba: 'Funcional · portal',
                    repeticionesPedidas: 1, aprobacionesNecesarias: 1, repeticiones: []
                }
                console.log(`\n🧪 ${caso.id} (${caso.codigo} · ${caso.jira}) · ${caso.titulo}`)

                const ejecutar = pruebas[caso.codigo]
                const permitido = caso.ejecucion === 'auto' || (caso.ejecucion === 'fallo' && process.env.PORTAL_PERMITIR_FALLO === '1')
                if (!ejecutar || !permitido) {
                    resultado.estado = 'NO EVALUADO'
                    resultado.errores.push(`Caso manual: ${caso.motivo ?? 'no se automatiza'}`)
                } else if (usanCuenta.has(caso.codigo) && (!CORREO || !CLAVE)) {
                    resultado.errores.push('Faltan GOOGLE_EMAIL y/o GOOGLE_PASSWORD en .env.local.')
                } else {
                    const pasos = new Pasos(page, testInfo)
                    try {
                        await ejecutar(new LoginPortal(page), pasos)
                        const fallas = pasos.turnos.flatMap(t => t.verificaciones.filter(x => !x.ok))
                        resultado.estado = fallas.length ? 'CON ERROR' : 'PASADO'
                        fallas.forEach(f => resultado.errores.push(`No cumple: ${f.regla}${f.fragmento ? ` («${f.fragmento}»)` : ''}`))
                    } catch (e) {
                        const fallas = pasos.turnos.flatMap(t => t.verificaciones.filter(x => !x.ok))
                        resultado.estado = fallas.length ? 'CON ERROR' : 'NO REPRODUCIDO'
                        fallas.forEach(f => resultado.errores.push(`No cumple: ${f.regla}${f.fragmento ? ` («${f.fragmento}»)` : ''}`))
                        resultado.errores.push(`La prueba no pudo seguir: ${mensajeDe(e)}`)
                    }
                    resultado.turnos = pasos.turnos
                }
                resultado.repeticiones = [{ numero: 1, estado: resultado.estado, errores: [...resultado.errores], turnos: resultado.turnos }]
                await testInfo.attach('resultado', { body: JSON.stringify(resultado), contentType: 'application/json' })
                console.log(`  📋 Estado: ${resultado.estado}${resultado.errores[0] ? ` — ${resultado.errores[0]}` : ''}`)
                if (resultado.estado === 'NO EVALUADO') test.skip(true, resultado.errores[0])
            })
        }
    })
}
