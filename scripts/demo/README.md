# Demo temporal por Cloudflare Tunnel

Acceso público temporal (HTTPS) para que un cliente pruebe el sistema sin hosting ni dominio. No es un despliegue.

```
Internet ─HTTPS─► Cloudflare (trycloudflare.com) ─► cloudflared ─► gateway 127.0.0.1:8090 ─┬─► frontend compilado
                                                                    (auth HTTP Basic)        └─► API demo 127.0.0.1:8020 ─► PostgreSQL reinitium_demo
```

- **Iniciar:** `powershell -ExecutionPolicy Bypass -File scripts\demo\start-demo.ps1`
  (`-Rebuild` recompila el frontend; `-ResetData` recrea la base de demostración).
- **Detener:** `powershell -ExecutionPolicy Bypass -File scripts\demo\stop-demo.ps1`
- Cada inicio genera una URL nueva. Las credenciales se generan una vez y quedan fuera del repositorio, en
  `%LOCALAPPDATA%\REINITIUM-demo\secrets.json` (borrar ese archivo y usar `-ResetData` para rotarlas).
- No usa ni modifica el entorno de desarrollo (5180 / 8010 / base `reinitium`).
- La API corre en modo producción: cookies `Secure`, CSRF, CORS limitado a la URL del túnel, sin `/api/docs`.
- PostgreSQL no se expone: el túnel sólo apunta al gateway.
