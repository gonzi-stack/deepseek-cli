---
name: deepseek-testing
description: Escribir, arreglar o evaluar tests.
---

# Testing

- Usá el framework y el estilo que ya tiene el proyecto.
- Probá comportamiento observable, no detalles internos.
- Priorizá lo que más duele si falla: dinero, permisos, datos. Después bordes: vacío, nulo, límites, error de dependencia.
- Mockeá solo los límites externos. Sin red, reloj ni azar sin controlar.
- Un test nuevo tiene que poder fallar: comprobalo.
- Si un test existente falla, averiguá si está mal el código o el test. Nunca cambies la aserción solo para que pase.
- Corré la suite y reportá el resultado real.
