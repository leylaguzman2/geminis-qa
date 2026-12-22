import { Locator, Page } from '@playwright/test'
import { CLAVE, CORREO, NoReproducido, PruebaPortal, verElemento, abrirMenuPerfil, cargarModulo, definirPruebasPortal, entrar, esperarVisible, v, visible } from '../utils/portal'

// Pruebas funcionales del inicio de sesión del Piloto (HU GOOG-406, Test
// Execution GOOG-434). No son conversaciones: cada caso es una serie de pasos de
// pantalla con verificaciones, y no usa el juez. Los casos (y cuáles se
// automatizan) están en test/Casos de prueba/casos-portal/casos-login.json.
// Las piezas comunes (pasos, verificaciones, la prueba de cada caso) están en
// test/utils/portal.ts, compartidas con Registro con Google y Recuperación de contraseña.
//
// Cuenta: la institucional de .env.local (GOOGLE_EMAIL / GOOGLE_PASSWORD), la
// misma con la que inicia sesión el resto del proyecto. Para no bloquearla:
//   - nunca se escribe una contraseña incorrecta con ese correo, salvo LOGIN-07
//     si PORTAL_PERMITIR_FALLO=1 (suma 1 intento fallido; 5 en 12 h la bloquean);
//   - LOGIN-09 a LOGIN-13 (bloqueo, recuperación, 12 horas) quedan NO EVALUADO:
//     necesitan una cuenta de prueba y esperas largas, se ejecutan a mano.
// Cada prueba usa un navegador sin sesión (como una ventana de incógnito).

const DATOS = cargarModulo('casos-login.json')
const MENSAJE_ERROR = 'Correo o contraseña incorrectos.'
// Casos que entran con la cuenta (los demás no necesitan credenciales).
const USAN_CUENTA = new Set(['LOGIN-06', 'LOGIN-07', 'LOGIN-14', 'LOGIN-15'])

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

// Campo visible y su etiqueta en el formulario (la etiqueta suele estar fuera del campo).
async function campoConEtiqueta(regla: string, campo: Locator, etiqueta: RegExp, textoFormulario: string, page: Page) {
    const r = await verElemento(regla, campo, page)
    const conEtiqueta = etiqueta.test(textoFormulario)
    return v(regla, r.ok && conEtiqueta, `${r.fragmento} · etiqueta ${conEtiqueta ? `«${textoFormulario.match(etiqueta)?.[0]}» encontrada` : 'NO encontrada'} en el formulario`)
}

// ---------- los casos ----------
const CASOS: Record<string, PruebaPortal> = {
    'LOGIN-01': async (login, pasos) => {
        await pasos.paso('Abrir la pantalla de entrada sin sesión iniciada', async () => {
            await login.abrirEntrada()
            const enKeycloak = await visible(login.formulario)
            return {
                observado: `Quedó en ${login.page.url().split('?')[0]}${enKeycloak ? ' (pasó directo al formulario de Keycloak)' : ''}`,
                verificaciones: [
                    await verElemento('Se ve la tarjeta «Iniciar sesión»', login.tarjetaIniciarSesion, login.page),
                    await verElemento('Se ve el botón «Entrar con cuenta institucional»', login.botonInstitucional, login.page),
                    await verElemento('Se ve el enlace «Aviso de privacidad»', login.enlacePrivacidad, login.page),
                    await verElemento('Se ve el enlace «Términos y condiciones»', login.enlaceTerminos, login.page)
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
            const cuerpo = await login.page.locator('body').innerText().catch(() => '')
            return {
                observado: `Texto del formulario: ${etiquetas.slice(0, 300)}`,
                verificaciones: [
                    await campoConEtiqueta('Campo «Correo institucional»', login.correo, /Correo institucional/i, etiquetas, login.page),
                    await campoConEtiqueta('Campo «Contraseña»', login.clave, /Contraseña/i, etiquetas, login.page),
                    await verElemento('Opción de mostrar la contraseña', login.mostrarClave, login.page),
                    await verElemento('Botón «Iniciar sesión»', login.botonIniciar, login.page, (t) => /Iniciar sesión/i.test(t)),
                    await verElemento('Enlace «¿No tiene cuenta? Registrarse»', login.enlaceRegistrarse, login.page, () => /No tiene cuenta/i.test(cuerpo))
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
            const texto = await abrirMenuPerfil(login.page)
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
definirPruebasPortal(DATOS, CASOS, USAN_CUENTA)
