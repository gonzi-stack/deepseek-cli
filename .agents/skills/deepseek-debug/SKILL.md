---
name: deepseek-debug
description: Diagnóstico de bugs: errores, tests que fallan, crashes o comportamiento inesperado.
---

# Debug

1. Reproducí el fallo y guardá el comando y el error completo. Si no podés, decilo y juntá evidencia (logs, versiones, entradas).
2. Leé el stack trace hasta el primer frame del proyecto.
3. Escribí una hipótesis que explique todos los síntomas y una forma de refutarla. Probala antes de arreglar.
4. Si falla, descartala y revertí lo que cambiaste para probarla. Para regresiones, mirá `git log` o usá bisect.
5. Arreglá la causa, no el síntoma. Sumá un test que falle sin el arreglo si el proyecto tiene tests.
6. Repetí la reproducción original y buscá el mismo patrón en otros lugares; reportalos.

No silencies el error, no borres ni saltees tests y no agregues reintentos para esconder una causa que no entendés.
