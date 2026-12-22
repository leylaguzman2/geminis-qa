import { Page, Locator } from '@playwright/test'
import { ENTRADA, HOST_APP, URL_AGENTES } from '../utils/sesion'

// Pantallas del inicio de sesión del Piloto (GOOG-406):
//   1. Pantalla de entrada (BASE_URL): tarjeta «Iniciar sesión», botón «Entrar con
//      cuenta institucional» y enlaces legales.
//   2. Formulario de Keycloak (sso-…geminisv.com): «Correo institucional»,
//      «Contraseña», mostrar contraseña, «Iniciar sesión», «¿No tiene cuenta? Registrarse».
//   3. Inicio de la plataforma (Gemini Enterprise, vertexaisearch.cloud.google).
// Los selectores de Keycloak son los mismos que usa test/setup/auth.setup.ts.
export class LoginPortal {
    constructor(readonly page: Page) {}

    // ---------- pantalla de entrada ----------
    async abrirEntrada() {
        await this.page.goto(ENTRADA)
        await this.page.waitForLoadState('domcontentloaded')
        await this.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
    }
    get tarjetaIniciarSesion(): Locator { return this.page.getByText(/^\s*Iniciar sesión\s*$/i).first() }
    get botonInstitucional(): Locator { return this.page.getByRole('button', { name: /Entrar con cuenta institucional/i }).or(this.page.getByRole('link', { name: /Entrar con cuenta institucional/i })).first() }
    get enlacePrivacidad(): Locator { return this.page.getByRole('link', { name: /Aviso de privacidad/i }).first() }
    get enlaceTerminos(): Locator { return this.page.getByRole('link', { name: /T[ée]rminos y condiciones/i }).first() }

    // ---------- Keycloak ----------
    get formulario(): Locator { return this.page.locator('#kc-form-login') }
    get correo(): Locator { return this.page.locator('#kc-form-login #username') }
    get clave(): Locator { return this.page.locator('#kc-form-login #password') }
    get botonIniciar(): Locator { return this.page.locator('#kc-login') }
    get mostrarClave(): Locator {
        return this.page.locator('#kc-form-login').locator('button[data-password-toggle], button[aria-label*="ontraseña" i], button[aria-label*="password" i], [data-password-toggle]').first()
    }
    get enlaceRegistrarse(): Locator { return this.page.getByRole('link', { name: /Registrarse/i }).first() }
    get mensajeError(): Locator { return this.page.getByText(/Correo o contraseña incorrectos/i).first() }
    get mensajeErrorCualquiera(): Locator {
        return this.page.locator('#input-error, #input-error-username, #input-error-password, #input-error-container-username, #input-error-container-password, .pf-v5-c-alert, .alert-error, .kc-feedback-text').filter({ hasText: /\S/ }).first()
    }

    // Llega al formulario de Keycloak desde la pantalla de entrada (o directo, si la entrada redirige sola).
    async irAlFormulario() {
        await this.abrirEntrada()
        if (!(await this.formulario.isVisible().catch(() => false))) {
            if (await this.botonInstitucional.isVisible().catch(() => false)) await this.botonInstitucional.click()
        }
        await this.formulario.waitFor({ state: 'visible', timeout: 45_000 })
    }

    async enviar(correo: string, clave: string) {
        await this.correo.fill(correo)
        await this.clave.fill(clave)
        await this.botonIniciar.click()
    }

    // Espera a llegar al inicio de la plataforma. Si Google Cloud pregunta con qué
    // sesión entrar, elige la primera (igual que auth.setup.ts).
    async esperarPlataforma(ms = 120_000): Promise<{ ok: boolean, detalle: string }> {
        const limite = Date.now() + ms
        let elegido = false
        while (Date.now() < limite) {
            const url = new URL(this.page.url())
            if (url.hostname === HOST_APP) {
                await this.page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
                return { ok: true, detalle: `Llegó a ${url.hostname}${url.pathname}` }
            }
            if (await this.formulario.isVisible().catch(() => false) && await this.mensajeErrorCualquiera.isVisible().catch(() => false)) {
                return { ok: false, detalle: `Keycloak mostró: «${(await this.mensajeErrorCualquiera.innerText()).trim()}»` }
            }
            if (url.hostname === 'auth.cloud.google' && !elegido) {
                const sesion = this.page.getByRole('button', { name: /^Acceder a la sesión/ }).first()
                if (await sesion.isVisible().catch(() => false)) { elegido = true; await sesion.click() }
            }
            await this.page.waitForTimeout(1_000)
        }
        return { ok: false, detalle: `No llegó al inicio de la plataforma en ${Math.round(ms / 1000)} s (quedó en ${this.page.url().split('?')[0]})` }
    }

    async enLaPlataforma(): Promise<boolean> {
        return new URL(this.page.url()).hostname === HOST_APP
    }

    // ---------- registro con Google (GOOG-407) ----------
    // «Continuar con Google»: en la pantalla de entrada o en el formulario de Keycloak (#social-google).
    get botonGoogle(): Locator {
        return this.page.getByRole('button', { name: /Continuar con Google/i }).or(this.page.getByRole('link', { name: /Continuar con Google/i })).or(this.page.locator('#social-google')).first()
    }

    // ---------- recuperación de contraseña (GOOG-408) ----------
    get enlaceOlvido(): Locator {
        return this.page.getByRole('link', { name: /Olvid[óo] su contraseña/i }).or(this.page.locator('#kc-form-login a[href*="reset-credentials"], a[href*="reset-credentials"]')).first()
    }
    get formularioRecuperacion(): Locator { return this.page.locator('#kc-reset-password-form, form[action*="reset-credentials"]').first() }
    get correoRecuperacion(): Locator { return this.formularioRecuperacion.locator('#username, input[name="username"], input[type="email"]').first() }
    get botonEnviarRecuperacion(): Locator { return this.formularioRecuperacion.locator('input[type="submit"], button[type="submit"]').first() }
    get botonReenviar(): Locator {
        return this.page.getByRole('button', { name: /Reenviar correo/i }).or(this.page.getByRole('link', { name: /Reenviar correo/i })).first()
    }

    // Llega a la pantalla para pedir el enlace de recuperación (desde el formulario de Keycloak).
    async irARecuperacion() {
        await this.irAlFormulario()
        await this.enlaceOlvido.click({ timeout: 15_000 })
        await this.formularioRecuperacion.waitFor({ state: 'visible', timeout: 30_000 })
    }

    // Intenta volver al inicio de la plataforma por URL directa.
    async volverAlInicioDirecto() {
        await this.page.goto(URL_AGENTES).catch(() => {})
        await this.page.waitForLoadState('domcontentloaded').catch(() => {})
        await this.page.waitForTimeout(5_000)
    }
}
