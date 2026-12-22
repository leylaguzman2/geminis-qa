import { Page, expect } from '@playwright/test'
import { Agente, urlConversacionNueva } from '../utils/agentes'
import { HOST_APP } from '../utils/sesion'

// Chat de un agente de Gemini Enterprise. Selectores confirmados en la
// exploración (evidencias/exploracion/chat-*-aria.yml, Paso 4 del manual).
export class ChatAgentePage {
    constructor(private page: Page) {}

    // Cuántos encabezados de respuesta había antes del último mensaje enviado: la respuesta de
    // ese mensaje empieza en el encabezado siguiente (puede venir en más de un bloque).
    private inicioRespuesta = -1
    // Alto del chat (scroll) antes de enviar el último mensaje: ahí empieza lo nuevo (mensaje + respuesta).
    private alturaAntes = 0

    // Área del chat que se desplaza. El portal usa shadow DOM, así que se busca recorriendo también
    // los shadowRoot: es el elemento desplazable más grande. Si se da «ir», se desplaza a esa posición.
    async desplazamiento(ir?: number): Promise<{ top: number, alto: number, total: number, propio: boolean }> {
        return this.page.evaluate((ir) => {
            const todos: Element[] = []
            const visitar = (raiz: Document | ShadowRoot) => { for (const el of Array.from(raiz.querySelectorAll('*'))) { todos.push(el); if ((el as any).shadowRoot) visitar((el as any).shadowRoot) } }
            visitar(document)
            let mejor: Element | null = null, area = 0
            for (const el of todos) {
                const cs = getComputedStyle(el)
                if (!/(auto|scroll)/.test(cs.overflowY) || el.scrollHeight <= el.clientHeight + 20) continue
                const a = el.clientWidth * el.clientHeight
                if (a > area) { area = a; mejor = el }
            }
            const el = (mejor ?? document.scrollingElement ?? document.documentElement) as HTMLElement
            if (typeof ir === 'number') el.scrollTop = ir
            return { top: el.scrollTop, alto: el.clientHeight, total: el.scrollHeight, propio: !!mejor }
        }, ir ?? null).catch(() => ({ top: 0, alto: 0, total: 0, propio: false }))
    }

    // Posiciones de desplazamiento para ver TODA la última respuesta, de arriba hacia abajo: empieza un
    // poco antes del mensaje enviado y avanza el 80 % de la pantalla cada vez (hasta 8 capturas).
    async posicionesRespuesta(): Promise<number[]> {
        const d = await this.desplazamiento()
        if (!d.alto || d.total <= d.alto + 20) return [d.top]
        const fondo = d.total - d.alto
        const inicio = Math.min(fondo, Math.max(0, (d.propio ? this.alturaAntes : 0) - 80))
        const paso = Math.max(200, Math.round(d.alto * 0.8))
        const lista: number[] = []
        for (let p = inicio; lista.length < 8; p += paso) {
            lista.push(Math.min(p, fondo))
            if (p >= fondo) break
        }
        return lista
    }

    // El campo "Preguntar a <agente>" no es un textbox: es un editor ProseMirror
    // dentro del shadow DOM de <ucs-search-bar> (los locators lo atraviesan).
    get campo() { return this.page.locator('ucs-search-bar div.ProseMirror') }

    // Mientras el agente genera ("Estamos trabajando en ello...") aparece "Detener".
    get botonDetener() { return this.page.getByRole('button', { name: 'Detener' }) }

    // Cada respuesta del agente empieza con este encabezado (oculto a la vista).
    // La versión del 24 nov 2026 cambió el texto de "Gemini respondió" a
    // "Gemini ha respondido": se aceptan los dos para no depender de la versión.
    get encabezadosRespuesta() { return this.page.getByRole('heading', { level: 2, name: ENCABEZADO_RESPUESTA }) }

    // Ventana "¡Te damos la bienvenida a Gemini Enterprise!" con el botón
    // "Comenzar". Aparece en cada navegador nuevo que abre Playwright (desde la
    // versión del 24 nov 2026) y tapa el chat: sin cerrarla, el mensaje nunca
    // llega a escribirse y la prueba se queda esperando.
    get botonComenzar() { return this.page.getByRole('button', { name: 'Comenzar', exact: true }) }

    // Si la ventana de bienvenida está a la vista, pulsa "Comenzar" y espera a
    // que se cierre. Todas las esperas tienen límite: si la ventana no está,
    // sigue de largo en pocos segundos. (Antes se usaba addLocatorHandler, pero
    // cerraba la ventana por su cuenta y el clic propio se quedaba esperando un
    // botón que ya no existía.)
    async cerrarBienvenida(esperaMs = 5_000) {
        const visible = await this.botonComenzar.waitFor({ state: 'visible', timeout: esperaMs }).then(() => true).catch(() => false)
        if (!visible) return
        console.log('  👋 Ventana de bienvenida de Gemini Enterprise: se pulsa "Comenzar"')
        await this.botonComenzar.click({ timeout: 5_000 }).catch(() => {})
        await this.botonComenzar.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {})
    }

    // "session/-" abre una conversación nueva: cada caso empieza de cero.
    async abrir(agente: Agente) {
        await this.page.goto(urlConversacionNueva(agente))
        await this.page.waitForLoadState('networkidle').catch(() => {})
        expect(new URL(this.page.url()).hostname, 'La sesión expiró — corre de nuevo: npm run auth').toBe(HOST_APP)
        await this.cerrarBienvenida()
        await expect(this.campo, 'No se encontró el campo para escribir').toBeVisible({ timeout: 30_000 })
    }

    // Envía el mensaje y espera la respuesta completa. Devuelve los segundos que tardó.
    async preguntar(mensaje: string): Promise<number> {
        const respuestasAntes = await this.encabezadosRespuesta.count()
        this.inicioRespuesta = respuestasAntes
        const antes = await this.desplazamiento()
        this.alturaAntes = antes.propio ? antes.total : 0
        const inicio = Date.now()

        // Por si la bienvenida aparece tarde: revisión rápida antes de escribir.
        await this.cerrarBienvenida(1_000)
        await this.campo.fill(mensaje, { timeout: 30_000 })
        await this.campo.press('Enter')

        // "Detener" aparece y desaparece; además se exige una respuesta nueva,
        // por si el agente contesta tan rápido que "Detener" no llega a verse.
        await this.botonDetener.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {})
        await this.botonDetener.waitFor({ state: 'hidden', timeout: 150_000 })
        // Al menos UNA respuesta nueva. Antes se exigía exactamente una más: si el portal mostraba la
        // respuesta en dos bloques (p. ej. cuando el agente busca en sus fuentes, NG-C-53 del 17-dic),
        // el conteo pasaba de 0 a 2 y la prueba decía «El agente no respondió» aunque sí respondió.
        await expect.poll(() => this.encabezadosRespuesta.count(), { message: 'El agente no respondió (no apareció ninguna respuesta nueva en 30 s)', timeout: 30_000 })
            .toBeGreaterThan(respuestasAntes)

        // El encabezado aparece apenas el agente EMPIEZA a escribir, y en la
        // versión del 24 nov 2026 el botón "Detener" ya no se llama así: sin esta
        // espera la respuesta se leía a medias (ej. «¿la sociedad será de una
        // sola» sin «persona o con socios?») y el juez calificaba un texto cortado.
        // Se considera terminada cuando el texto no cambia durante 4 s seguidos.
        await this.esperarRespuestaCompleta()

        return Math.round((Date.now() - inicio) / 10) / 100
    }

    private async esperarRespuestaCompleta(limiteMs = 180_000) {
        const fin = Date.now() + limiteMs
        let anterior = ''
        let estable = 0
        while (Date.now() < fin) {
            await this.page.waitForTimeout(1_000)
            const { texto } = await this.leerUltimaRespuesta()
            if (texto && texto === anterior) {
                if (++estable >= 4) return
            } else {
                estable = 0
                anterior = texto
            }
        }
        throw new Error(`La respuesta del agente siguió cambiando durante ${limiteMs / 1000} s`)
    }

    // ÚLTIMA respuesta del agente. innerText no ve el shadow DOM, así que se lee
    // el árbol de accesibilidad de <main> y se toma lo que hay entre el último
    // "Gemini respondió" / "Gemini ha respondido" y los botones de valoración / el campo. Devuelve:
    //   arbol → el trozo del árbol tal cual (tablas, enlaces, botón "Fuentes")
    //   texto → solo lo que lee una persona (para las reglas y el reporte)
    async leerUltimaRespuesta(): Promise<{ texto: string, arbol: string }> {
        const completo = await this.page.getByRole('main').ariaSnapshot()
        const encabezados = [...completo.matchAll(ENCABEZADO_EN_ARBOL)]
        // Desde el primer encabezado de la respuesta al último mensaje (todos sus bloques); si no se
        // sabe, desde el último encabezado, como antes.
        const n = this.inicioRespuesta >= 0 && this.inicioRespuesta < encabezados.length ? this.inicioRespuesta : encabezados.length - 1
        const desde = encabezados.length ? encabezados[n].index! : -1
        let arbol = desde >= 0 ? completo.slice(desde) : completo
        // Hasta el campo para escribir y, antes, hasta los botones de valoración del ÚLTIMO bloque
        // (los botones de un bloque intermedio se omiten al armar el texto).
        const campo = arbol.indexOf('- search:')
        if (campo > 0) arbol = arbol.slice(0, campo)
        const valoracion = arbol.lastIndexOf('button "Respuesta correcta"')
        if (valoracion > 0) arbol = arbol.slice(0, valoracion)
        // Sin los encabezados ocultos «Gemini respondió» (el primero y los de bloques siguientes).
        arbol = arbol.split('\n').filter((l, i) => i > 0 && !/heading "Gemini (?:ha respondido|respondió)"/.test(l)).join('\n')
        return { texto: textoLegible(arbol), arbol }
    }
}

// Enlaces de la respuesta (las «fuentes» que da el agente): en el árbol de accesibilidad
// cada enlace trae su dirección en una línea «/url: https://…». También se toman las
// direcciones escritas en el texto. Sin repetidos y sin los enlaces del propio portal.
export function enlacesDe(arbol: string, texto = ''): string[] {
    const urls = [
        ...[...arbol.matchAll(/^\s*- \/url:\s*"?([^"\s]+)"?\s*$/gm)].map(m => m[1]),
        ...[...texto.matchAll(/https?:\/\/[^\s<>()«»"']+/g)].map(m => m[0].replace(/[.,;:]+$/, ''))
    ]
    const vistos = new Set<string>()
    return urls.filter(u => {
        try {
            const url = new URL(u)
            if (!/^https?:$/.test(url.protocol) || /geminisv\.com$|google\.com$|googleusercontent\.com$|gstatic\.com$/i.test(url.hostname)) return false
            url.hash = ''
            const clave = url.href
            if (vistos.has(clave)) return false
            vistos.add(clave)
            return true
        } catch { return false }
    })
}

// Encabezado oculto que precede a cada respuesta, en sus dos versiones conocidas.
const ENCABEZADO_RESPUESTA = /^Gemini (ha respondido|respondió)$/
const ENCABEZADO_EN_ARBOL = /heading "Gemini (?:ha respondido|respondió)"/g

// Roles del árbol que se omiten con todo su contenido: botones (citas, copiar),
// imágenes, separadores, enlaces técnicos (/url) y celdas (el texto de la fila
// ya viene completo en el nombre de "row").
const OMITIR = ['button', 'img', 'separator', '/url', 'cell', 'columnheader']
// Bloques: cada uno es una línea del texto final (párrafo, punto de lista,
// título, fila de tabla).
const BLOQUES = ['paragraph', 'listitem', 'heading', 'row']
// Trozos dentro de un bloque: el árbol parte un párrafo cada vez que cambia el
// formato (texto normal, negrita, enlace…). Se vuelven a unir en una sola línea;
// antes cada negrita quedaba en una línea aparte en el Word.
const EN_LINEA = ['text', 'strong', 'emphasis', 'code', 'link']

function textoLegible(arbol: string): string {
    const lineas: string[] = []
    let bloque: { sangria: number, partes: string[], vineta: boolean } | null = null
    let omitirMasProfundoQue = -1

    const cerrarBloque = () => {
        if (!bloque) return
        const texto = bloque.partes.join(' ')
            .replace(/\s+/g, ' ')
            .replace(/\s+([.,;:!?)»%])/g, '$1')
            .replace(/([(«¿¡])\s+/g, '$1')
            .trim()
        if (texto) lineas.push(bloque.vineta ? `• ${texto}` : texto)
        bloque = null
    }

    for (const linea of arbol.split('\n')) {
        const sangria = linea.search(/\S/)
        if (sangria < 0) continue
        if (omitirMasProfundoQue >= 0 && sangria > omitirMasProfundoQue) continue
        omitirMasProfundoQue = -1

        // - rol "nombre" [atributos]: contenido
        const m = linea.match(/^\s*- (\/url|[a-z]+)(?: "((?:[^"\\]|\\.)*)")?(?: \[[^\]]*\])?:?\s*(.*)$/)
        if (!m) continue
        const [, rol, nombre, contenido] = m
        const limpio = (t?: string) => (t ?? '').replace(/^"(.*)"$/, '$1').replace(/\\"/g, '"').trim()

        // Todo lo que no está más adentro que el bloque abierto lo cierra.
        if (bloque && sangria <= bloque.sangria) cerrarBloque()

        if (OMITIR.includes(rol)) {
            omitirMasProfundoQue = sangria
            continue
        }
        if (BLOQUES.includes(rol)) {
            // Un bloque dentro de otro (lista anidada): el de afuera se cierra antes.
            cerrarBloque()
            bloque = { sangria, partes: [], vineta: rol === 'listitem' }
            const propio = rol === 'row' ? limpio(nombre) : limpio(contenido) || limpio(nombre)
            if (propio) bloque.partes.push(propio)
            continue
        }
        if (EN_LINEA.includes(rol)) {
            const valor = rol === 'link' ? limpio(nombre) || limpio(contenido) : limpio(contenido) || limpio(nombre)
            if (!valor) continue
            if (bloque) bloque.partes.push(valor)
            else lineas.push(valor)
        }
    }
    cerrarBloque()
    return lineas.join('\n')
}
