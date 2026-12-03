# Punto Fijo

Lector que muestra un documento palabra por palabra en un punto fijo, a las palabras por minuto (PPM) que elijas.

## Usarla en esta PC

Doble clic en `Abrir en esta PC.cmd`. Se abre en el navegador; deja abierta la ventana negra mientras la usas. En Chrome o Edge puedes instalarla con el icono que aparece en la barra de direcciones. Una vez instalada, abre sin esa ventana.

## Usarla en el celular u otros dispositivos

Hay que publicarla una vez en un hosting con HTTPS. Con GitHub Pages:

1. Crea un repositorio público en github.com.
2. En *Add file > Upload files*, arrastra todo el contenido de esta carpeta, incluidas `icons` y `vendor`.
3. En *Settings > Pages*, elige la rama `main`, carpeta `/ (root)`, y guarda.
4. En uno o dos minutos GitHub te da el enlace. Ábrelo en cada dispositivo.
5. Instálala. Android: menú de Chrome > *Instalar aplicación*. iPhone: en Safari, *Compartir > Agregar a inicio*.

Lo publicado es solo la aplicación. Tus documentos se guardan en cada dispositivo y no se sincronizan.

## Teclado

| Tecla | Acción |
|---|---|
| Espacio | Leer o pausar |
| ← → | 10 palabras atrás o adelante |
| Shift + ← → | Frase anterior o siguiente |
| ↑ ↓ | Subir o bajar 25 PPM |
| Esc | Volver a la biblioteca |

## Límites

- Los PDF escaneados necesitan pasar antes por OCR.
- No abre EPUB con protección DRM ni archivos `.doc` antiguos.
- En PDF con tablas, fórmulas o varias columnas el orden de las palabras puede no ser perfecto.

## Si modificas la aplicación

Sube el número de `VERSION` en `sw.js`; si no, los dispositivos seguirán usando la copia guardada.

Incluye [PDF.js](https://mozilla.github.io/pdf.js/) 4.10.38 de Mozilla (licencia Apache 2.0).
