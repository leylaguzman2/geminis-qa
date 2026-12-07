import fs from 'fs'
import path from 'path'

// Borra la sesión guardada de las pruebas (npm run sesion:limpiar).
// La próxima vez, npm run auth / npm run caso inician sesión de cero en el
// portal de BASE_URL (.env.local).
//
//   npm run sesion:limpiar          → auth/sesion.json y auth/sesion-info.json
//   npm run sesion:limpiar:todo     → además, los perfiles de Chrome de
//                                     "npm run sesion" y la sesión del piloto antiguo
//                                     (cierre antes esas ventanas de Chrome)
//
// Solo borra copias locales: la sesión en el portal se cierra desde el propio
// portal (su nombre, abajo a la izquierda → Cerrar sesión).

const todo = process.argv.includes('--todo')
const carpeta = path.resolve('auth')
const archivos = ['sesion.json', 'sesion-info.json', ...(todo ? ['sesion-piloto-antiguo.json'] : [])]
let borrados = 0

for (const nombre of archivos) {
    const ruta = path.join(carpeta, nombre)
    if (fs.existsSync(ruta)) { fs.rmSync(ruta, { force: true }); console.log(`🗑️  auth/${nombre}`); borrados++ }
}
if (todo && fs.existsSync(carpeta)) {
    for (const nombre of fs.readdirSync(carpeta).filter(n => n.startsWith('perfil-chrome'))) {
        try {
            fs.rmSync(path.join(carpeta, nombre), { recursive: true, force: true })
            console.log(`🗑️  auth/${nombre}/`); borrados++
        } catch {
            console.log(`⚠️  No se pudo borrar auth/${nombre}: cierre las ventanas de Chrome que abrió "npm run sesion" y repita.`)
        }
    }
}
console.log(borrados ? '✅ Sesión de las pruebas borrada. Siguiente paso: npm run auth' : 'ℹ️  No había ninguna sesión guardada.')
