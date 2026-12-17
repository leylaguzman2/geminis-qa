import { spawnSync } from 'child_process'
import readline from 'readline/promises'

// Menú para ejecutar casos de prueba (npm run casos):
//   1. ¿Qué agente?          (la lista sale de los casos: un agente nuevo aparece solo)
//   2. ¿Qué caso o casos?    (agrupados por categoría)
//   3. Se ejecutan y se documentan en "Resultados de pruebas"
//   4. ¿Seguir ejecutando casos o finalizar?
// Un caso directo, sin menú (script "caso" = este archivo con --lista):
//   npm run caso                 → lista cada caso con su comando para copiar
//   npm run caso SAS-RAZ-01      → ejecuta ese caso (se pueden poner varios ids)
//
// La lista sale de Playwright (--list) para que siempre coincida con
// test/Casos de prueba/casos-de-prueba.ts sin repetirla aquí.
// El comando se arma como texto: con shell (necesario en Windows para npx)
// Node ya no acepta pasar los argumentos por separado.
const BASE = 'npx playwright test --project=agentes'

interface Caso { id: string, agente: string, categoria: string, titulo: string }

function listarCasos(): Caso[] {
    const r = spawnSync(`${BASE} --grep @casos --list --reporter=list`, { encoding: 'utf8', shell: true })
    const casos: Caso[] = []
    for (const linea of (r.stdout ?? '').split('\n')) {
        // "... › SAS-RAZ-01 · Cree su SAS · Razonamiento · Reparto de acciones"
        const m = linea.match(/› ([A-Z]+-[A-Z]+-\d+[A-Z]?) · (.+?) · (.+?) · (.+?)\s*$/)
        if (m) casos.push({ id: m[1], agente: m[2], categoria: m[3], titulo: m[4] })
    }
    return casos
}

function ejecutar(ids: string[]): number {
    console.log(`\n▶️  Ejecutando: ${ids.join(', ')}\n`)
    // Se ancla con " · " para que SAS-RAZ-01 no ejecute también un SAS-RAZ-010.
    const patron = ids.map(id => `${id} · `).join('|')
    const r = spawnSync(`${BASE} --grep "${patron}"`, { stdio: 'inherit', shell: true })
    return r.status ?? 1
}

// Se abre y cierra readline en cada pregunta: mientras corren las pruebas la
// consola es de Playwright, y un readline abierto podría quedarse con la entrada.
async function preguntar(texto: string): Promise<string> {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
    const respuesta = await rl.question(texto)
    rl.close()
    return respuesta.trim()
}

async function elegirAgente(casos: Caso[]): Promise<string | null> {
    const agentes = [...new Set(casos.map(c => c.agente))]
    while (true) {
        console.log('\n🤖 ¿Qué agente quieres probar?\n')
        agentes.forEach((a, i) => console.log(`   ${i + 1}. ${a} (${casos.filter(c => c.agente === a).length} casos)`))
        console.log('   0. Salir')
        const r = await preguntar('\n👉 Opción: ')
        if (r === '0' || r === '') return null
        const agente = agentes[Number(r) - 1]
        if (agente) return agente
        console.log(`❌ "${r}" no es una opción de la lista`)
    }
}

async function elegirCasos(casos: Caso[], agente: string): Promise<string[] | null> {
    const delAgente = casos.filter(c => c.agente === agente)
    while (true) {
        console.log(`\n🧪 Casos de prueba de "${agente}":`)
        let categoria = ''
        delAgente.forEach((c, i) => {
            if (c.categoria !== categoria) {
                categoria = c.categoria
                console.log(`\n   ${categoria}`)
            }
            console.log(`   ${String(i + 1).padStart(3)}. ${c.id} · ${c.titulo}`)
        })
        console.log('\n   Escribe uno o varios números o ids separados por coma (ej. 1,3 o SAS-RAZ-01),')
        console.log('   "todos" para todos los de este agente, o 0 para volver a elegir agente.')
        const r = (await preguntar('\n👉 Casos: ')).toLowerCase()
        if (r === '0' || r === '') return null
        if (r === 'todos') return delAgente.map(c => c.id)

        const elegidos: string[] = []
        let valido = true
        for (const parte of r.split(/[,\s]+/).filter(Boolean)) {
            const caso = delAgente.find(c => c.id.toLowerCase() === parte) ?? delAgente[Number(parte) - 1]
            if (!caso) {
                console.log(`❌ "${parte}" no es un caso de la lista`)
                valido = false
                break
            }
            elegidos.push(caso.id)
        }
        if (valido && elegidos.length) return [...new Set(elegidos)]
    }
}

async function seguir(): Promise<boolean> {
    while (true) {
        console.log('\n🔁 ¿Deseas seguir ejecutando casos de prueba?\n')
        console.log('   1. Sí, elegir otra vez')
        console.log('   2. Finalizar')
        const r = await preguntar('\n👉 Opción: ')
        if (r === '1') return true
        if (r === '2' || r === '') return false
        console.log(`❌ "${r}" no es una opción`)
    }
}

const casos = listarCasos()
if (!casos.length) {
    console.log('❌ No se encontraron casos (¿compila test/Casos de prueba/casos-de-prueba.ts?)')
    process.exit(1)
}

// Atajo: ids como argumentos → se ejecutan sin menú.
const soloLista = process.argv.includes('--lista')
const argumentos = process.argv.slice(2).filter(a => a !== '--lista').map(a => a.toUpperCase())

// "npm run caso" sin id: lista cada caso con el comando exacto para ejecutarlo.
if (soloLista && !argumentos.length) {
    let agente = ''
    let categoria = ''
    for (const c of casos) {
        if (c.agente !== agente) {
            agente = c.agente
            console.log(`\n🤖 ${agente}`)
        }
        if (c.categoria !== categoria) {
            categoria = c.categoria
            console.log(`\n   ${categoria}`)
        }
        console.log(`     npm run caso ${c.id.padEnd(12)} # ${c.titulo}`)
    }
    console.log('\n👉 Copia el comando del caso que quieras ejecutar.')
    process.exit(0)
}

if (argumentos.length) {
    const desconocidos = argumentos.filter(a => !casos.some(c => c.id === a))
    if (desconocidos.length) {
        console.log(`❌ Casos que no existen: ${desconocidos.join(', ')}`)
        process.exit(1)
    }
    process.exit(ejecutar(argumentos))
}

console.log('\n══════════ Geminis QA · Casos de prueba ══════════')
while (true) {
    const agente = await elegirAgente(casos)
    if (!agente) break
    const ids = await elegirCasos(casos, agente)
    if (!ids) continue
    ejecutar(ids)
    if (!await seguir()) break
}
console.log('\n👋 Fin. Los resultados quedan en la carpeta "Resultados de pruebas" (Resultados.html).')
