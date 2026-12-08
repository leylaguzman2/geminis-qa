import { test, Locator, Page, TestInfo } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { ResultadoCaso, TurnoEjecutado, Verificacion } from '../Casos de prueba/tipos'
import { LoginPortal } from '../pageobjects/login-portal.page'
import { capturar, mensajeDe } from '../utils/reglas'

// Pruebas funcionales del inicio de sesión del Piloto (HU GOOG-406, Test
// Execution GOOG-434). No son conversaciones: cada caso es una serie de pasos de
// pantalla con verificaciones, y no usa el juez. Los casos (y cuáles se
// automatizan) están en test/Casos de prueba/casos-portal/casos-login.json.
//
// Cuenta: la institucional de .env.local (GOOGLE_EMAIL / GOOGLE_PASSWORD), la
// misma con la que inicia sesión el resto del proyecto. Para no bloquearla:
//   - nunca se escribe una contraseña incorrecta con ese correo, salvo LOGIN-07
//     si PORTAL_PERMITIR_FALLO=1 (suma 1 intento fallido; 5 en 12 h la bloquean);
//   - LOGIN-09 a LOGIN-13 (bloqueo, recuperación, 12 horas) quedan NO EVALUADO:
//     necesitan una cuenta de prueba y esperas largas, se ejecutan a mano.
// Cada prueba usa un navegador sin sesión (como una ventana de incógnito).
//
// Resultado de cada caso: PASADO (todas las verificaciones cumplen), CON ERROR
// (alguna no cumple: posible bug), NO REPRODUCIDO (la prueba no pudo hacer un
// paso, p. ej. no encontró un botón: revisar la prueba o el ambiente) o
// NO EVALUADO (caso manual).

type CasoPortal = { id: string, codigo: string, jira: string, grupo: string, titulo: string, esperado: string, ejecucion: 'auto' | 'fallo' | 'manual', motivo?: string }
const ARCHIVO = path.resolve('test/Casos de prueba/casos-portal/casos-login.json')
const DATOS = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8')) as { modulo: string, historia: string, testExecution: string, casos: CasoPortal[] }
const MODULO = DATOS.modulo   // «Inicio de sesión»: así aparece en el panel y en la evidencia
const CORREO = process.env.GOOGLE_EMAIL || ''
const CLAVE = process.env.GOOGLE_PASSWORD || ''
const MENSAJE_ERROR = 'Correo o contraseña incorrectos.'
// Casos que entran con la cuenta (los demás no necesitan credenciales).
const USAN_CUENTA = new Set(['LOGIN-06', 'LOGIN-07', 'LOGIN-14', 'LOGIN-15'])

// Error que no viene del portal sino de la prueba (no encontró algo para seguir).
class NoReproducido extends Error {}

// Lleva los pasos de un caso: cada paso guarda lo observado, sus verificaciones y una captura.
class Pasos {
    turnos: TurnoEjecutado[] = []
    constructor(private page: Page, private info: TestInfo) {}

    async paso(accion: string, hacer: () => Promise<{ observado: string, verificaciones?: Verificacion[] }>) {
        console.log(`  ▶ ${accion}`)
        const inicio = Date.now()
        const n = String(this.turnos.length + 1).padStart(2, '0')
        try {
            const r = await hacer()
            const captura = await capturar(this.page, this.info, `paso-${n}`)
            this.turnos.push({ mensaje: accion, respuesta: r.observado, segundos: Math.round((Date.now() - inicio) / 1000), captura, verificaciones: r.verificaciones ?? [] })
            for (const v of r.verificaciones ?? []) console.log(`    ${v.ok ? '✅' : '❌'} ${v.regla}${v.fragmento ? ` — «${v.fragmento}»` : ''}`)
        } catch (e) {
            const captura = await capturar(this.page, this.info, `paso-${n}-no-completado`)
            this.turnos.push({ mensaje: accion, respuesta: `No se pudo completar: ${mensajeDe(e)}`, segundos: Math.round((Date.now() - inicio) / 1000), captura, verificaciones: [] })
            throw e instanceof NoReproducido ? e : new NoReproducido(`${accion}: ${mensajeDe(e)}`)
        }
    }
}

const visible = (l: { isVisible: () => Promise<boolean> }) => l.isVisible().catch(() => false)
const v = (regla: string, ok: boolean, fragmento?: string): Verificacion => ({ regla, ok, ...(fragmento ? { fragmento: fragmento.slice(0, 200) } : {}) })
async function esperarVisible(l: { waitFor: (o: any) => Promise<void> }, ms = 15_000) { return l.waitFor({ state: 'visible', timeout: ms }).then(() => true).catch(() => false) }

// Abre un enlace legal (puede abrir pestaña nueva) y revisa que tenga contenido.
async function revisarEnlaceLegal(page: Page, enlace: Locator, tema: RegExp, nombre: string) {
    if (!(await visible(enlace))) throw new NoReproducido(`no encontré el enlace «${nombre}» en la pantalla de entrada (ver LOGIN-01)`)
    const nueva = page.context().waitForEvent('page', { timeout: 8_000 }).catch(() => null)
    await enlace.click()
    const pestaña = (await nueva) ?? page
    await pestaña.waitForLoadState('domcontentloaded', { timeout: 30_000 }).catch(() => {})
    await pestaña.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
    const texto = (await pestaña.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').trim()
    const url = pestaña.url()
    if (pestaña !== page) await pestaña.bringToFront().catch(() => {})
    const error = /\b404\b|not found|no encontrad|error/i.test(texto.slice(0, 300))
    return {
        observado: `Se abrió ${pestaña === page ? 'en la misma pestaña' : 'en una pestaña nueva'}: ${url.split('?')[0]}. Texto: ${texto.length} caracteres.`,
        verificaciones: [
            v('La página abre sin error ni página vacía', texto.length > 200 && !error, texto.slice(0, 120)),
            v(`El contenido corresponde a ${nombre}`, tema.test(texto), texto.match(tema)?.[0])
        ],
        pestaña
    }
}

async function entrar(login: LoginPortal, pasos: Pasos, etiqueta = 'Iniciar sesión con el correo y la contraseña correctos') {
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

// ---------- los casos ----------
const CASOS: Record<string, (login: LoginPortal, pasos: Pasos) => Promise<void>> = {
    'LOGIN-01': async (login, pasos) => {
        await pasos.paso('Abrir la pantalla de entrada sin sesión iniciada', async () => {
            await login.abrirEntrada()
            const enKeycloak = await visible(login.formulario)
            return {
                observado: `Quedó en ${login.page.url().split('?')[0]}${enKeycloak ? ' (pasó directo al formulario de Keycloak)' : ''}`,
                verificaciones: [
                    v('Se ve la tarjeta «Iniciar sesión»', await visible(login.tarjetaIniciarSesion)),
                    v('Se ve el botón «Entrar con cuenta institucional»', await visible(login.botonInstitucional)),
                    v('Se ve el enlace «Aviso de privacidad»', await visible(login.enlacePrivacidad)),
                    v('Se ve el enlace «Términos y condiciones»', await visible(login.enlaceTerminos))
                ]
            }
        })
    },
    'LOGIN-02': async (login, pasos) => {
        await pasos.paso('Abrir la pantalla de entrada', async () => { await login.abrirEntrada(); return { observado: login.page.url().split('?')[0] } })
        await pasos.paso('Tocar «Aviso de privacidad»', async () => {
            const r = await revisarEnlaceLegal(login.page, login.enlacePrivacidad, /privacidad|datos personales/i, 'el Aviso de privacidad')
            return { observado: r.observado, verificaciones: r.verificaciones }
        })
    },
    'LOGIN-03': async (login, pasos) => {
        await pasos.paso('Abrir la pantalla de entrada', async () => { await login.abrirEntrada(); return { observado: login.page.url().split('?')[0] } })
        await pasos.paso('Tocar «Términos y condiciones»', async () => {
            const r = await revisarEnlaceLegal(login.page, login.enlaceTerminos, /t[ée]rminos|condiciones de uso/i, 'los Términos y condiciones')
            return { observado: r.observado, verificaciones: r.verificaciones }
        })
    },
    'LOGIN-04': async (login, pasos) => {
        await pasos.paso('Abrir la pantalla de entrada', async () => {
            await login.abrirEntrada()
            if (!(await visible(login.botonInstitucional))) throw new NoReproducido('no encontré el botón «Entrar con cuenta institucional» (ver LOGIN-01)')
            return { observado: login.page.url().split('?')[0] }
        })
        await pasos.paso('Tocar «Entrar con cuenta institucional»', async () => {
            await login.botonInstitucional.click()
            const ok = await esperarVisible(login.formulario, 45_000)
            return { observado: `Llegó a ${login.page.url().split('?')[0]}`, verificaciones: [v('Se muestra el formulario de inicio de sesión de Keycloak', ok)] }
        })
    },
    'LOGIN-05': async (login, pasos) => {
        await pasos.paso('Llegar al formulario de Keycloak', async () => { await login.irAlFormulario(); return { observado: login.page.url().split('?')[0] } })
        await pasos.paso('Revisar los elementos del formulario', async () => {
            const etiquetas = (await login.formulario.innerText().catch(() => '')).replace(/\s+/g, ' ')
            return {
                observado: `Texto del formulario: ${etiquetas.slice(0, 300)}`,
                verificaciones: [
                    v('Campo «Correo institucional»', await visible(login.correo) && /Correo institucional/i.test(etiquetas)),
                    v('Campo «Contraseña»', await visible(login.clave) && /Contraseña/i.test(etiquetas)),
                    v('Opción de mostrar la contraseña', await visible(login.mostrarClave)),
                    v('Botón «Iniciar sesión»', await visible(login.botonIniciar) && /Iniciar sesión/i.test((await login.botonIniciar.inputValue().catch(() => '')) + (await login.botonIniciar.innerText().catch(() => '')))),
                    v('Enlace «¿No tiene cuenta? Registrarse»', await visible(login.enlaceRegistrarse) && /No tiene cuenta/i.test(await login.page.locator('body').innerText()))
                ]
            }
        })
        await pasos.paso('Escribir un texto en «Contraseña» y activar y desactivar «mostrar contraseña»', async () => {
            if (!(await visible(login.mostrarClave))) throw new NoReproducido('no encontré la opción de mostrar contraseña')
            await login.clave.fill('TextoDePrueba123')   // texto inventado: no se envía
            const antes = await login.clave.getAttribute('type')
            await login.mostrarClave.click()
            const visibleAhora = await login.clave.getAttribute('type')
            await login.mostrarClave.click()
            const despues = await login.clave.getAttribute('type')
            await login.clave.fill('')
            return {
                observado: `Tipo del campo: ${antes} → ${visibleAhora} → ${despues}`,
                verificaciones: [v('Al activar la opción, la contraseña se ve en texto legible', visibleAhora === 'text'), v('Al desactivarla, vuelve a ocultarse', despues === 'password')]
            }
        })
    },
    'LOGIN-06': async (login, pasos) => { await entrar(login, pasos) },
    'LOGIN-07': async (login, pasos) => {
        await pasos.paso('Llegar al formulario de Keycloak', async () => { await login.irAlFormulario(); return { observado: login.page.url().split('?')[0] } })
        await pasos.paso('Escribir el correo correcto con una contraseña incorrecta (1 intento fallido)', async () => {
            await login.enviar(CORREO, `Incorrecta-${Date.now()}`)
            const ok = await esperarVisible(login.mensajeError, 20_000)
            const texto = ok ? (await login.mensajeError.innerText()).trim() : (await login.mensajeErrorCualquiera.innerText().catch(() => '—')).trim()
            const vacia = (await login.clave.inputValue().catch(() => 'x')) === ''
            return { observado: `Mensaje: «${texto}»`, verificaciones: [v(`Se muestra «${MENSAJE_ERROR}»`, texto === MENSAJE_ERROR, texto), v('El campo de contraseña queda vacío', vacia)] }
        })
        await pasos.paso('Volver a intentar con la contraseña correcta', async () => {
            await login.enviar(CORREO, CLAVE)
            const r = await login.esperarPlataforma()
            return { observado: r.detalle, verificaciones: [v('El formulario permite otro intento y con la contraseña correcta el usuario entra', r.ok, r.ok ? undefined : r.detalle)] }
        })
    },
    'LOGIN-08': async (login, pasos) => {
        await pasos.paso('Llegar al formulario de Keycloak', async () => { await login.irAlFormulario(); return { observado: login.page.url().split('?')[0] } })
        await pasos.paso('Escribir un correo que no tiene cuenta con cualquier contraseña', async () => {
            const correoFalso = `qa.no.existe.${Date.now()}@goes.gob.sv`   // no afecta ninguna cuenta real
            await login.enviar(correoFalso, `Cualquiera-${Date.now()}`)
            const ok = await esperarVisible(login.mensajeError, 20_000)
            const texto = ok ? (await login.mensajeError.innerText()).trim() : (await login.mensajeErrorCualquiera.innerText().catch(() => '—')).trim()
            const vacia = (await login.clave.inputValue().catch(() => 'x')) === ''
            return {
                observado: `Correo usado: ${correoFalso}. Mensaje: «${texto}»`,
                verificaciones: [v(`Se muestra exactamente «${MENSAJE_ERROR}» (el mismo que con contraseña incorrecta)`, texto === MENSAJE_ERROR, texto), v('El mensaje no revela si el correo existe', !/no existe|no registrad|usuario inv|cuenta no/i.test(texto), texto), v('El campo de contraseña queda vacío', vacia)]
            }
        })
    },
    'LOGIN-14': async (login, pasos) => {
        await entrar(login, pasos, 'Iniciar sesión (precondición, LOGIN-06)')
        await pasos.paso('Abrir el menú de perfil', async () => {
            const page = login.page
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
            const texto = (await page.locator('body').innerText()).replace(/\s+/g, ' ')
            return {
                observado: `Texto visible con el menú abierto (extracto): ${texto.slice(0, 250)}`,
                verificaciones: [v('Muestra el correo del usuario', texto.toLowerCase().includes(CORREO.toLowerCase())), v('Muestra la opción «Cerrar sesión»', /Cerrar sesión/i.test(texto))]
            }
        })
    },
    'LOGIN-15': async (login, pasos) => {
        await entrar(login, pasos, 'Iniciar sesión (precondición, LOGIN-06)')
        await pasos.paso('Abrir el menú de perfil y tocar «Cerrar sesión»', async () => {
            const page = login.page
            const cerrar = page.getByRole('menuitem', { name: /Cerrar sesión/i }).or(page.getByRole('button', { name: /Cerrar sesión/i })).or(page.getByRole('link', { name: /Cerrar sesión/i })).first()
            if (!(await visible(cerrar))) {
                const menu = page.getByRole('button', { name: /cuenta|perfil|account|profile/i }).first()
                if (await visible(menu)) await menu.click()
            }
            if (!(await esperarVisible(cerrar, 10_000))) throw new NoReproducido('no encontré «Cerrar sesión» (falta ajustar el selector a la pantalla real)')
            await cerrar.click()
            await page.waitForLoadState('domcontentloaded').catch(() => {})
            await page.waitForTimeout(5_000)
            const fuera = !(await login.enLaPlataforma())
            return { observado: `Después de cerrar sesión quedó en ${page.url().split('?')[0]}`, verificaciones: [v('Regresa a la pantalla de entrada (sale de la plataforma)', fuera, page.url().split('?')[0])] }
        })
        await pasos.paso('Intentar volver al inicio de la plataforma por URL directa', async () => {
            await login.volverAlInicioDirecto()
            const pideLogin = !(await login.enLaPlataforma()) || await visible(login.formulario)
            return { observado: `Quedó en ${login.page.url().split('?')[0]}`, verificaciones: [v('La plataforma pide autenticarse de nuevo', pideLogin, login.page.url().split('?')[0])] }
        })
    }
}

// ---------- pruebas ----------
test.describe(`Geminys - ${MODULO} (portal) @casos`, () => {
    // Navegador sin sesión guardada: como una ventana de incógnito.
    test.use({ storageState: { cookies: [], origins: [] } })

    for (const caso of DATOS.casos) {
        test(`${caso.id} · ${MODULO} · Funcional · ${caso.titulo}`, async ({ page }, testInfo) => {
            test.setTimeout(6 * 60_000)
            testInfo.annotations.push({ type: 'grupo', description: caso.grupo })
            const resultado: ResultadoCaso = {
                id: caso.id, agente: MODULO, categoria: 'Funcional', grupo: caso.grupo, severidad: caso.grupo === 'Negativo' ? 'Alta' : 'Media',
                refSuite: `Jira ${caso.jira} · Excel ${caso.codigo} · HU ${DATOS.historia}`, versionFicha: `HU ${DATOS.historia} (criterios de aceptación)`,
                titulo: caso.titulo, esperado: caso.esperado, estado: 'NO REPRODUCIDO', errores: [], turnos: [], tipoPrueba: 'Funcional · portal',
                repeticionesPedidas: 1, aprobacionesNecesarias: 1, repeticiones: []
            }
            console.log(`\n🧪 ${caso.id} (${caso.codigo} · ${caso.jira}) · ${caso.titulo}`)

            const ejecutar = CASOS[caso.codigo]
            const permitido = caso.ejecucion === 'auto' || (caso.ejecucion === 'fallo' && process.env.PORTAL_PERMITIR_FALLO === '1')
            if (!ejecutar || !permitido) {
                resultado.estado = 'NO EVALUADO'
                resultado.errores.push(`Caso manual: ${caso.motivo ?? 'no se automatiza'}`)
            } else if (USAN_CUENTA.has(caso.codigo) && (!CORREO || !CLAVE)) {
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
