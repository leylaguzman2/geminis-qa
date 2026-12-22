import { Page } from '@playwright/test'
import { HOST_APP } from '../utils/sesion'
import { CORREO, NoReproducido, PruebaPortal, abrirMenuPerfil, cargarModulo, definirPruebasPortal, entrar, esperarVisible, textoDe, v, visible } from '../utils/portal'
import { LoginPortal } from '../pageobjects/login-portal.page'

// Registro e inicio de sesión con Google a través de Keycloak (HU GOOG-407, Test Execution GOOG-450).
// Casos en test/Casos de prueba/casos-portal/casos-google.json. Se automatiza lo que se puede probar
// sin una cuenta de Google de prueba y sin crear ni cambiar cuentas:
//   - GOOGLE-01: «Continuar con Google» pasa por Keycloak (se revisa la cadena de direcciones hasta la
//     pantalla de Google; no se inicia sesión en Google).
//   - GOOGLE-05: la cuenta de .env.local (creada antes de habilitar Google) entra igual que siempre.
//   - GOOGLE-11: el acceso con Google falla (se simula el regreso de Google con el permiso rechazado y
//     con una respuesta inválida) y se muestra el mensaje de error.
// Los demás necesitan cuentas de Google de prueba o la consola de Keycloak: quedan NO EVALUADO (manuales).

const DATOS = cargarModulo('casos-google.json')
const MENSAJE_GOOGLE = 'No se pudo completar el acceso con Google. Intente de nuevo o entre con su correo.'
const USAN_CUENTA = new Set(['GOOGLE-05'])
const BROKER = /\/realms\/[^/]+\/broker\/google\//i
const esGoogle = (u: string) => { try { return /(^|\.)accounts\.google\.com$/i.test(new URL(u).hostname) } catch { return false } }

// Toca «Continuar con Google» (en la entrada o en el formulario de Keycloak) y espera la pantalla de
// Google. Devuelve las direcciones por las que pasó y la última (la de Google).
async function irAGoogle(login: LoginPortal): Promise<{ recorrido: string[], google: string }> {
    const page = login.page
    const recorrido: string[] = []
    const anotar = (u: string) => { if (recorrido[recorrido.length - 1] !== u) recorrido.push(u) }
    page.on('request', r => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) anotar(r.url()) })
    await login.abrirEntrada()
    if (!(await visible(login.botonGoogle))) {
        if (await visible(login.botonInstitucional)) await login.botonInstitucional.click()
        await esperarVisible(login.botonGoogle, 30_000)
    }
    if (!(await visible(login.botonGoogle))) throw new NoReproducido('no encontré «Continuar con Google» ni en la pantalla de entrada ni en el formulario de Keycloak')
    await login.botonGoogle.click()
    const limite = Date.now() + 45_000
    while (Date.now() < limite && !esGoogle(page.url())) await page.waitForTimeout(500)
    if (!esGoogle(page.url())) throw new NoReproducido(`no se llegó a la pantalla de Google en 45 s (quedó en ${page.url().split('?')[0]})`)
    await page.waitForLoadState('domcontentloaded').catch(() => {})
    return { recorrido, google: page.url() }
}
const sinConsulta = (u: string) => u.split('?')[0]

// Regreso simulado de Google a Keycloak (redirect_uri) con los parámetros que se indiquen.
async function regresarDeGoogle(page: Page, google: string, parametros: Record<string, string>) {
    const g = new URL(google)
    const vuelta = g.searchParams.get('redirect_uri')
    if (!vuelta) throw new NoReproducido('la dirección de Google no trae redirect_uri (no se puede simular el regreso)')
    const u = new URL(vuelta)
    for (const [k, val] of Object.entries(parametros)) u.searchParams.set(k, val)
    await page.goto(u.toString()).catch(() => {})
    await page.waitForLoadState('domcontentloaded').catch(() => {})
    await page.waitForTimeout(3_000)
    return u
}

const CASOS: Record<string, PruebaPortal> = {
    'GOOGLE-01': async (login, pasos) => {
        let datos: { recorrido: string[], google: string } = { recorrido: [], google: '' }
        await pasos.paso('Abrir la pantalla de entrada (sin sesión) y tocar «Continuar con Google»', async () => {
            datos = await irAGoogle(login)
            return { observado: `Recorrido: ${datos.recorrido.map(u => new URL(u).hostname + new URL(u).pathname).join(' → ')}` }
        })
        await pasos.paso('Revisar la cadena de direcciones hasta la pantalla de Google', async () => {
            const g = new URL(datos.google)
            const vuelta = g.searchParams.get('redirect_uri') ?? ''
            const iGoogle = datos.recorrido.findIndex(esGoogle)
            const anterior = iGoogle > 0 ? datos.recorrido[iGoogle - 1] : ''
            const porKeycloak = datos.recorrido.slice(0, iGoogle < 0 ? undefined : iGoogle).some(u => BROKER.test(u))
            return {
                observado: `Antes de Google: ${sinConsulta(anterior) || '—'} · Regreso configurado (redirect_uri): ${vuelta || '—'}`,
                verificaciones: [
                    v('Antes de llegar a Google pasa por el proveedor de identidad de Keycloak (/realms/…/broker/google/…)', porKeycloak, datos.recorrido.find(u => BROKER.test(u)) && sinConsulta(datos.recorrido.find(u => BROKER.test(u))!)),
                    v('La pantalla de Google se abre desde Keycloak, no desde la aplicación', !!anterior && !new URL(anterior).hostname.includes(HOST_APP) && (BROKER.test(anterior) || /\/realms\//.test(anterior)), sinConsulta(anterior)),
                    v('Al volver de Google regresa por Keycloak (redirect_uri al proveedor de identidad)', BROKER.test(vuelta), vuelta)
                ]
            }
        })
    },
    'GOOGLE-05': async (login, pasos) => {
        await entrar(login, pasos, 'Iniciar sesión con el correo y la contraseña de siempre (cuenta creada antes de habilitar Google)')
        await pasos.paso('Revisar que no aparecieron pasos nuevos ni pedidos de vinculación y abrir el menú de perfil', async () => {
            const texto = await abrirMenuPerfil(login.page)
            return {
                observado: `Texto visible con el menú abierto (extracto): ${texto.slice(0, 250)}`,
                verificaciones: [
                    v('El perfil muestra su mismo correo', texto.toLowerCase().includes(CORREO.toLowerCase())),
                    v('No se pide vincular la cuenta con Google ni completar datos', !/vincul|link (your )?account|actualizar (la )?cuenta|update account/i.test(texto))
                ]
            }
        })
    },
    'GOOGLE-11': async (login, pasos) => {
        let google = ''
        await pasos.paso('Tocar «Continuar con Google» hasta la pantalla de Google (sin elegir cuenta)', async () => {
            google = (await irAGoogle(login)).google
            return { observado: `Pantalla de Google: ${sinConsulta(google)}` }
        })
        const revisar = async (detalle: string) => {
            const texto = await textoDe(login.page)
            const fuera = !(await login.enLaPlataforma())
            const reintentar = await visible(login.botonGoogle) || await visible(login.formulario) || await visible(login.botonInstitucional)
            return {
                observado: `${detalle} Quedó en ${sinConsulta(login.page.url())}. Texto: ${texto.slice(0, 200)}`,
                verificaciones: [
                    v(`Se muestra «${MENSAJE_GOOGLE}»`, texto.includes(MENSAJE_GOOGLE), texto.slice(0, 200)),
                    v('El usuario no entra a la plataforma', fuera, sinConsulta(login.page.url())),
                    v('Puede volver a intentarlo o entrar con su correo', reintentar)
                ]
            }
        }
        await pasos.paso('Simular que Google regresa con el permiso rechazado (error=access_denied)', async () => {
            const g = new URL(google)
            await regresarDeGoogle(login.page, google, { error: 'access_denied', state: g.searchParams.get('state') ?? '' })
            return revisar('Regreso simulado con error=access_denied.')
        })
        await pasos.paso('Simular que Google regresa con una respuesta inválida (code y state alterados)', async () => {
            await regresarDeGoogle(login.page, google, { code: `invalido-${Date.now()}`, state: `alterado-${Date.now()}` })
            return revisar('Regreso simulado con code y state alterados.')
        })
    }
}

definirPruebasPortal(DATOS, CASOS, USAN_CUENTA)
