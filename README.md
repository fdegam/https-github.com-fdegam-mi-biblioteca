# Mi biblioteca

Catálogo de los libros y discos/vinilos que tenemos en casa, publicado con GitHub Pages.

- **Libros**: se añaden por ISBN (escribiéndolo o escaneando el código de barras con el móvil). Título, autor y portada se rellenan solos.
- **Discos y vinilos**: se añaden por código de barras o buscando «artista álbum», y luego se elige la edición.
- Buscador, filtros por género, estado de lectura o formato, y orden.

## Quién puede editar

Cualquiera con el enlace puede **ver** la biblioteca. Solo pueden **añadir, editar o borrar** las personas con acceso de escritura a este repositorio:

1. Invitar a alguien: *Settings → Collaborators → Add people*.
2. Cada editor crea su token: GitHub → *Settings → Developer settings → Fine-grained tokens → Generate new token*, con acceso solo a este repositorio y permiso **Contents: Read and write**.
3. En la web, pulsa ⚙️ y pega el token. Queda guardado solo en ese navegador.

## Datos

Todo se guarda en `data/libros.json` y `data/discos.json`.
