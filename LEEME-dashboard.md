# Dashboard que se actualiza solo

Archivos de este zip (cópialos encima del proyecto, respetando las carpetas):

- test/utils/publicar-dashboard.ts  (nuevo)
- test/utils/reporte-casos.ts       (al terminar cada corrida publica el dashboard)
- scripts/publicar-dashboard.mts    (nuevo: npm run dashboard)
- package.json                      (agrega el script "dashboard")
- .env.example                      (agrega DASHBOARD_CARPETA)

Pasos una sola vez:
1. Instala Google Drive para escritorio y entra con leyla.guzman@goes.gob.sv.
2. En .env.local agrega:  DASHBOARD_CARPETA=G:\Mi unidad\QA MINEC
3. Ejecuta:  npm run dashboard

Desde ahí, cada corrida (npm run caso, npm run casos, npm test) deja
qa-minec-dashboard.json en esa carpeta; Drive lo sube y el dashboard lo lee
al abrirse o con el botón «Actualizar».
