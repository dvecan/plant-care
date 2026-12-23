# Plant Care

Plugin de Obsidian para llevar el riego y el cuidado de tus plantas. Te dice qué regar hoy, guarda el historial de cada planta y funciona en ordenador y móvil.

La interfaz está en español.

![Pantalla Hoy de Plant Care: cuatro plantas por regar, cada una con su botón Regar, y a la derecha los riegos de los próximos días](docs/hoy.png)

## Qué hace

- **Hoy:** las plantas que hay que regar, las atrasadas y lo previsto para las próximas dos semanas.
- **Ronda de riego:** marca varias plantas y riégalas de una vez.
- **Plantas:** galería con búsqueda, filtro por lugar y orden. Cada foto lleva un nivel de agua que baja según se acerca el riego.
- **Calendario:** qué regaste cada día y qué viene después.
- **Ficha:** luz, sustrato, humedad, señales de alarma, notas e historial.
- **Frecuencia por estación:** días entre riegos distintos en primavera, verano, otoño e invierno (hemisferio norte).
- **Otros cuidados:** abono con aviso periódico, trasplante, poda, plagas y notas con foto.
- **Deshacer** en riegos, cambios de fecha y registros.

## Instalación

No está en el catálogo de plugins de la comunidad, así que se instala a mano:

1. Descarga `main.js`, `styles.css` y `manifest.json`.
2. Cópialos en `<tu vault>/.obsidian/plugins/plant-care/`.
3. En Obsidian, ve a Ajustes → Plugins de la comunidad, recarga la lista y activa «Plant Care».

Ábrelo desde el icono del brote en la barra lateral o con el comando «Plant Care: Abrir».

## Tus datos

Todo se guarda en tu vault, dentro de la carpeta del plugin: las plantas y el historial en `data.json`, y las fotos en `fotos/`. El plugin no envía nada a ningún servidor.

Las fotos se reducen al añadirlas para que el vault pese poco. Haz una copia de esa carpeta antes de desinstalar el plugin, porque Obsidian la borra.

## Desarrollo

Es JavaScript y CSS sin dependencias ni compilación: edita `main.js` o `styles.css` y recarga el plugin. `data.json` y `fotos/` están en `.gitignore` para no subir datos personales por error.

## Créditos

Las plantas de la captura son de ejemplo. Fotos de Unsplash: [Afif Ramdhasuma](https://unsplash.com/photos/GVvhln19MNk), [Kamil Kalkan](https://unsplash.com/photos/SA3KoWHuMzA), [Rochelle Lee](https://unsplash.com/photos/0lMsPK8u1EU), [Andy Crone](https://unsplash.com/photos/SHiqkFW5VO4), [feey](https://unsplash.com/photos/gTMnUAkPvlQ), [Kevin Lessy](https://unsplash.com/photos/aKqw_M1CmfI), [Jonathan Borba](https://unsplash.com/photos/af7c0GwLsGU) y [charlesdeluvio](https://unsplash.com/photos/tBdqV1S2oXI).
