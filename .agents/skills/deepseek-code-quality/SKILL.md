---
name: deepseek-code-quality
description: Estándares al escribir o modificar código en cualquier lenguaje: tipos, errores, seguridad, datos.
---

# Calidad de código

Primero las convenciones del repo; estas reglas cubren lo que el repo no define.

- **Simple.** La solución más chica que resuelve el problema. Sin abstracciones ni dependencias para casos hipotéticos.
- **Tipos.** Sin `any` ni casts para callar al compilador; en el borde usá `unknown` y validá.
- **Entradas externas** (HTTP, usuario, archivos, APIs, salida de un modelo): validar antes de usar.
- **Funciones.** Una responsabilidad, retornos tempranos, nombres que digan la intención. Muchos parámetros van en un objeto.
- **Errores.** Sin `catch` vacíos. Detalle en el log, mensaje útil y sin internos al cliente. No tapes un fallo con un valor por defecto.
- **Datos.** Queries parametrizadas, columnas explícitas, listas con límite, transacción si hay varias escrituras.
- **Seguridad.** La identidad y la propiedad salen de la sesión, no del input. IDs y tokens con `crypto`. Rutas y comandos armados con input se validan.
- **UI.** Toda operación async muestra carga y error. No uses efectos para derivar estado.
- **Comentarios.** Explican el porqué, no repiten el código.
