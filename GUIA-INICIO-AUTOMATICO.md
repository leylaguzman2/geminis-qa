# Panel QA: inicio automático en Windows (para revisar después)

Objetivo: que el panel (`http://localhost:4000`) arranque solo al iniciar sesión en
Windows, sin dejar abierta la ventana de PowerShell ni ejecutar `npm run panel`.

> Debe arrancar con su usuario al iniciar sesión, **no como servicio de Windows**:
> el panel abre el navegador con su sesión de Gemini y un servicio corre fuera de
> su sesión, así que no la encontraría.

## Pasos (sin permisos de administrador)

1. En la carpeta del proyecto (`C:\Users\Usuario\Desktop\geminys-qa`) cree el archivo
   `iniciar-panel.vbs` con este contenido:

   ```vbscript
   Set sh = CreateObject("WScript.Shell")
   sh.CurrentDirectory = "C:\Users\Usuario\Desktop\geminys-qa"
   sh.Run "cmd /c npm run panel -- --sin-abrir > panel.log 2>&1", 0, False
   ```

   El `0` lo ejecuta oculto. Lo que antes salía en PowerShell queda en `panel.log`.
   `--sin-abrir` evita que se abra el navegador cada vez que entra a Windows.

2. Pulse **Windows + R**, escriba `shell:startup` y Enter (se abre su carpeta de Inicio).
3. Copie ahí un **acceso directo** a `iniciar-panel.vbs`
   (clic derecho › Mostrar más opciones › Enviar a › Escritorio, y mueva el acceso directo).
4. Para probar sin reiniciar: doble clic en `iniciar-panel.vbs` y abra `http://localhost:4000`.

## A tener en cuenta

- La computadora debe estar encendida y con su sesión iniciada.
- **Si actualiza los archivos del panel**, reinícielo: cierre «Node.js JavaScript Runtime»
  en el Administrador de tareas y vuelva a hacer doble clic en `iniciar-panel.vbs`
  (o cierre sesión y vuelva a entrar).
- Si la página no abre, revise `panel.log`.
- No ejecute `npm run panel` a mano mientras esté activo el oculto (los dos usan el puerto 4000).
- Para dejar de iniciarlo solo, borre el acceso directo de la carpeta de Inicio.

Pendiente (si se decide): incluir el `.vbs` en el proyecto, comandos para activar y
quitar el inicio automático y un botón «Reiniciar panel».
