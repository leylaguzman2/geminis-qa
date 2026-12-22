import { CORREO, NoReproducido, PruebaPortal, verElemento, cargarModulo, definirPruebasPortal, esperarVisible, textoDe, v, visible } from '../utils/portal'
import { LoginPortal } from '../pageobjects/login-portal.page'

// Recuperación de contraseña en Keycloak (HU GOOG-408, Test Execution GOOG-451).
// Casos en test/Casos de prueba/casos-portal/casos-recuperacion.json. Se automatiza la PANTALLA:
//   - RECUP-01: el enlace «¿Olvidó su contraseña?» y la pantalla para pedir el enlace.
//   - RECUP-02: con el correo de .env.local, el mensaje genérico y la ayuda (envía 1 correo de
//     recuperación a esa cuenta; que llegue desde soporte@geminisv.com se revisa a mano).
//   - RECUP-03: con un correo inventado sin cuenta, el mismo mensaje y la misma ayuda.
//   - RECUP-04: «Reenviar correo» desactivado al inicio, se activa tras la espera y muestra
//     «Le enviamos el correo de nuevo.» (con un correo inventado: no envía correos reales).
// Nunca se cambia una contraseña ni se usan enlaces del correo: RECUP-05 a 11 son manuales.

const DATOS = cargarModulo('casos-recuperacion.json')
const MENSAJE = 'Si su correo tiene una cuenta, le enviamos un enlace para cambiar su contraseña.'
const AYUDA = 'Si no recibe el correo en unos minutos, revise que lo escribió bien, busque en su carpeta de spam o regístrese si aún no tiene cuenta.'
const REENVIADO = 'Le enviamos el correo de nuevo.'
const USAN_CUENTA = new Set(['RECUP-02'])
const correoInventado = () => `qa.no.existe.${Date.now()}@goes.gob.sv`   // no corresponde a ninguna cuenta

async function pedirEnlace(login: LoginPortal, correo: string) {
    await login.irARecuperacion()
    await login.correoRecuperacion.fill(correo)
    await login.botonEnviarRecuperacion.click()
    await login.page.waitForLoadState('domcontentloaded').catch(() => {})
    await login.page.getByText(MENSAJE).first().waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {})
    return textoDe(login.page)
}
const verificarMensaje = (texto: string) => [
    v(`Se muestra «${MENSAJE}»`, texto.includes(MENSAJE), texto.slice(0, 200)),
    v('Debajo se muestra la ayuda («Si no recibe el correo en unos minutos…»)', texto.includes(AYUDA), texto.slice(0, 300))
]

const CASOS: Record<string, PruebaPortal> = {
    'RECUP-01': async (login, pasos) => {
        await pasos.paso('Llegar al formulario de Keycloak («Entrar con cuenta institucional»)', async () => {
            await login.irAlFormulario()
            return { observado: login.page.url().split('?')[0], verificaciones: [await verElemento('El formulario muestra el enlace «¿Olvidó su contraseña?»', login.enlaceOlvido, login.page)] }
        })
        await pasos.paso('Tocar «¿Olvidó su contraseña?»', async () => {
            if (!(await visible(login.enlaceOlvido))) throw new NoReproducido('no encontré el enlace «¿Olvidó su contraseña?»')
            await login.enlaceOlvido.click()
            const ok = await esperarVisible(login.formularioRecuperacion, 30_000)
            return {
                observado: `Llegó a ${login.page.url().split('?')[0]}`,
                verificaciones: [v('Se abre la pantalla para escribir el correo y pedir el enlace', ok && await visible(login.correoRecuperacion) && await visible(login.botonEnviarRecuperacion))]
            }
        })
    },
    'RECUP-02': async (login, pasos) => {
        await pasos.paso('Pedir el enlace de recuperación con el correo de la cuenta (.env.local)', async () => {
            const texto = await pedirEnlace(login, CORREO)
            return { observado: `Correo usado: ${CORREO}. Pendiente a mano: revisar que llegue el enlace desde soporte@geminisv.com. Texto: ${texto.slice(0, 250)}`, verificaciones: verificarMensaje(texto) }
        })
    },
    'RECUP-03': async (login, pasos) => {
        const correo = correoInventado()
        await pasos.paso('Pedir el enlace de recuperación con un correo que no tiene cuenta', async () => {
            const texto = await pedirEnlace(login, correo)
            const sinAyuda = texto.replace(AYUDA, '')
            return {
                observado: `Correo usado: ${correo}. Texto: ${texto.slice(0, 250)}`,
                verificaciones: [...verificarMensaje(texto), v('No da pistas de que el correo no existe', !/no existe|no est[áa] registrad|no tiene (una )?cuenta|usuario no encontrado|user not found|invalid/i.test(sinAyuda), sinAyuda.slice(0, 200))]
            }
        })
    },
    'RECUP-04': async (login, pasos) => {
        const correo = correoInventado()
        await pasos.paso('Pedir el enlace de recuperación (correo inventado: no se envía ningún correo real)', async () => {
            const texto = await pedirEnlace(login, correo)
            return { observado: `Correo usado: ${correo}`, verificaciones: verificarMensaje(texto) }
        })
        await pasos.paso('Revisar que «Reenviar correo» no se puede usar de inmediato', async () => {
            if (!(await esperarVisible(login.botonReenviar, 10_000))) throw new NoReproducido('no encontré «Reenviar correo» en la pantalla de confirmación')
            const desactivado = await login.botonReenviar.isDisabled().catch(() => false) || (await login.botonReenviar.getAttribute('aria-disabled')) === 'true'
            return { observado: `«Reenviar correo» ${desactivado ? 'desactivado' : 'activo'} al inicio`, verificaciones: [v('«Reenviar correo» está desactivado al inicio', desactivado)] }
        })
        await pasos.paso('Esperar a que «Reenviar correo» se active (hasta 5 min) y tocarlo', async () => {
            const inicio = Date.now()
            const activo = async () => !(await login.botonReenviar.isDisabled().catch(() => true)) && (await login.botonReenviar.getAttribute('aria-disabled').catch(() => null)) !== 'true'
            while (Date.now() - inicio < 5 * 60_000 && !(await activo())) await login.page.waitForTimeout(2_000)
            const segundos = Math.round((Date.now() - inicio) / 1000)
            if (!(await activo())) return { observado: `No se activó en ${segundos} s`, verificaciones: [v('«Reenviar correo» se activa tras la espera', false, `${segundos} s`)] }
            await login.botonReenviar.click()
            const ok = await esperarVisible(login.page.getByText(REENVIADO).first(), 20_000)
            return {
                observado: `Se activó a los ${segundos} s (aprox.). Pendiente a mano con un correo real: que llegue el nuevo correo desde soporte@geminisv.com.`,
                verificaciones: [v('«Reenviar correo» se activa tras la espera', true, `${segundos} s`), v(`Al tocarlo se muestra «${REENVIADO}»`, ok)]
            }
        })
    }
}

definirPruebasPortal(DATOS, CASOS, USAN_CUENTA)
