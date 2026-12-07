// Forma de un extracto de ficha para el juez (ver fuentes.ts).
export interface FichaFuente {
    agente: string                       // nombre del agente como en agentes.ts
    version: string                      // ficha y versión de la que sale el extracto
    comun: string                        // reglas, restricciones y derivaciones del agente
    temas: Record<string, string>        // una ficha de tema por clave T-xx
    casos: Record<string, string[]>      // C-xx de la sección F → temas que toca
}
