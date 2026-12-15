from __future__ import annotations

import fcntl
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import tkinter as tk
from pathlib import Path
from tkinter import filedialog, messagebox, ttk

import uvicorn
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.requests import Request
from starlette.responses import Response

HOST = "127.0.0.1"
PORT = 8501
URL = f"http://{HOST}:{PORT}"
TITLE = "BLIND UP"
CONTENT_SECURITY_POLICY = (
    "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; "
    "media-src 'self' blob:; style-src 'self' 'unsafe-inline'; "
    "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
)


def user_directory(variable: str, fallback: Path) -> Path:
    configured = Path(os.environ.get(variable, ""))
    return (configured if configured.is_absolute() else fallback) / "blind-up"


def readable_folder(path: Path) -> bool:
    return path.is_absolute() and path.is_dir() and os.access(path, os.R_OK | os.X_OK)


def music_folder(window: tk.Tk, settings_path: Path) -> Path | None:
    try:
        saved = Path(
            json.loads(settings_path.read_text(encoding="utf-8"))["music_folder"]
        )
    except (OSError, ValueError, TypeError, KeyError):
        saved = None
    if saved is not None and readable_folder(saved):
        return saved

    initial = Path.home() / "Music"
    if saved is not None and readable_folder(saved.parent):
        initial = saved.parent
    if not readable_folder(initial):
        initial = Path.home()

    while True:
        selection = filedialog.askdirectory(
            parent=window,
            initialdir=initial,
            title="Choisis ton dossier de musique",
            mustexist=True,
        )
        if not selection:
            return None
        path = Path(selection)
        if readable_folder(path):
            return path
        messagebox.showerror(
            TITLE, "Sélectionne un dossier accessible en lecture.", parent=window
        )


def save_music_folder(settings_path: Path, folder: Path) -> None:
    settings_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", dir=settings_path.parent, delete=False
    ) as temporary:
        temporary_path = Path(temporary.name)
        try:
            json.dump({"music_folder": str(folder)}, temporary, ensure_ascii=False)
            temporary.close()
            temporary_path.replace(settings_path)
        finally:
            temporary_path.unlink(missing_ok=True)


def open_browser(window: tk.Tk) -> None:
    environment = os.environ.copy()
    if getattr(sys, "frozen", False):
        original_search_path = environment.get("LD_LIBRARY_PATH_ORIG")
        if original_search_path is None:
            environment.pop("LD_LIBRARY_PATH", None)
        else:
            environment["LD_LIBRARY_PATH"] = original_search_path
    try:
        process = subprocess.Popen(["xdg-open", URL], env=environment)
    except OSError:
        messagebox.showerror(TITLE, f"Ouvre {URL} dans ton navigateur.", parent=window)
        return

    def check_opened() -> None:
        result = process.poll()
        if result is None:
            window.after(200, check_opened)
        elif result != 0:
            messagebox.showerror(
                TITLE, f"Ouvre {URL} dans ton navigateur.", parent=window
            )

    # Only the main window stays open long enough to report browser failures.
    if window.state() != "withdrawn":
        window.after(200, check_opened)


def local_server(data: Path, library: Path) -> uvicorn.Server:
    os.environ.update(
        BLINDUP_DB_PATH=str(data / "blindup.db"),
        BLINDUP_LIBRARY_ROOT_PATH=str(library),
        BLINDUP_STORAGE_DIR=str(data / "storage"),
        BLINDUP_COVERS_DIR=str(data / "storage" / "covers"),
    )
    if getattr(sys, "frozen", False):
        tools = Path(sys.executable).resolve().parent / "media-tools" / "bin"
        os.environ["PATH"] = (
            str(tools) + os.pathsep + os.environ.get("PATH", os.defpath)
        )

    from app.main import app

    @app.middleware("http")
    async def local_requests(request: Request, call_next):
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            origin = request.headers.get("origin")
            if (origin is not None and origin != URL) or (
                request.headers.get("sec-fetch-site") == "cross-site"
            ):
                return Response(status_code=403)
        response = await call_next(request)
        response.headers["Content-Security-Policy"] = CONTENT_SECURITY_POLICY
        return response

    app.add_middleware(TrustedHostMiddleware, allowed_hosts=[HOST])
    return uvicorn.Server(
        uvicorn.Config(
            app,
            host=HOST,
            port=PORT,
            loop="asyncio",
            http="h11",
            ws="none",
            lifespan="on",
            proxy_headers=False,
            timeout_graceful_shutdown=3,
        )
    )


def run_window(
    window: tk.Tk, server: uvicorn.Server, listener: socket.socket, instance
) -> None:
    content = ttk.Frame(window, padding=18)
    content.pack(fill="both", expand=True)
    ttk.Label(content, text=URL).pack(pady=(0, 12))
    ttk.Button(
        content, text="Ouvrir BLIND UP", command=lambda: open_browser(window)
    ).pack(side="left", padx=(0, 8))
    ttk.Button(content, text="Quitter", command=window.destroy).pack(side="right")

    worker = threading.Thread(target=server.run, kwargs={"sockets": [listener]})

    def show_when_ready() -> None:
        if server.started:
            instance.write(URL)
            instance.flush()
            window.deiconify()
            open_browser(window)
        elif worker.is_alive():
            window.after(50, show_when_ready)
        else:
            messagebox.showerror(
                TITLE, "Le serveur local n’a pas démarré.", parent=window
            )
            window.destroy()

    worker.start()
    window.after(50, show_when_ready)
    try:
        window.mainloop()
    finally:
        instance.seek(0)
        instance.truncate()
        instance.flush()
        server.should_exit = True
        worker.join()


def launch(window: tk.Tk) -> None:
    home = Path.home()
    config = user_directory("XDG_CONFIG_HOME", home / ".config") / "settings.json"
    data = user_directory("XDG_DATA_HOME", home / ".local" / "share")
    state = user_directory("XDG_STATE_HOME", home / ".local" / "state")
    runtime = user_directory("XDG_RUNTIME_DIR", state / "run")
    runtime.mkdir(mode=0o700, parents=True, exist_ok=True)

    with (runtime / "instance.lock").open("a+", encoding="utf-8") as instance:
        try:
            fcntl.flock(instance, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            instance.seek(0)
            if instance.read() == URL:
                open_browser(window)
            else:
                messagebox.showinfo(
                    TITLE, "BLIND UP est déjà en cours de démarrage.", parent=window
                )
            return
        instance.truncate(0)

        library = music_folder(window, config)
        if library is None:
            return
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                listener.bind((HOST, PORT))
            except OSError as error:
                messagebox.showerror(
                    TITLE,
                    f"Impossible d’ouvrir le port local {PORT}.\n{error.strerror}",
                    parent=window,
                )
                return
            data.mkdir(mode=0o700, parents=True, exist_ok=True)
            save_music_folder(config, library)
            run_window(window, local_server(data, library), listener, instance)


def main() -> None:
    window = tk.Tk()
    window.title(TITLE)
    window.withdraw()
    try:
        launch(window)
    except OSError as error:
        messagebox.showerror(
            TITLE, f"Impossible de lancer BLIND UP.\n{error}", parent=window
        )
    finally:
        try:
            window.destroy()
        except tk.TclError:
            pass


if __name__ == "__main__":
    main()
