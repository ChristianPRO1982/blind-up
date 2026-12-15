# BlindUp

[![Release](https://img.shields.io/github/v/release/ChristianPRO1982/blind-up?display_name=tag)](https://github.com/ChristianPRO1982/blind-up/releases)
![Python 3.11](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-07405E?logo=sqlite&logoColor=white)
![Vanilla JS](https://img.shields.io/badge/Vanilla_JS-F7DF1E?logo=javascript&logoColor=black)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![pytest](https://img.shields.io/badge/pytest-tested-0A9EDC?logo=pytest&logoColor=white)
![Ruff](https://img.shields.io/badge/Ruff-linted-D7FF64?logo=ruff&logoColor=black)

**EN 🇬🇧 Turn your local music library into a loud, fast, addictive party blind test built for one host and a full room of players.**

**New: BlindUp mode mixes classic Blind Test with a Time's Up-style progression across 3 rounds with different rules (classic, reverse, escalation).**

---

**FR 🇫🇷 Transforme ta bibliothèque audio locale en blind test de soirée, nerveux, festif et prêt à mettre toute la salle en jeu autour d'un seul animateur.**

**Nouveauté : le mode BlindUp fusionne Blind Test et Time's Up en 3 manches aux règles différentes (classique, reverse, escalation).**

---

## Lancer BlindUp en local

### 1. Créer ton fichier `.env`

Copie le fichier d'exemple :

```bash
cp .env.example .env
```

Puis adapte les chemins selon ton PC dans `.env` :

```dotenv
BLINDUP_HOST_MUSIC_LIBRARY=/chemin/vers/tes/fichiers-audio
BLINDUP_HOST_COVERS_DIR=/chemin/vers/ton/dossier-covers
```

Le fichier [docker-compose.yml](docker-compose.yml) utilise ces variables pour monter les dossiers `/music-library` et `/covers`.

Le montage `/music-library` doit rester **inscriptible** pour modifier les tags audio et exporter `song_list.tsv`. Le montage `/covers` doit aussi être inscriptible pour sauvegarder les pochettes extraites.

### 2. Lancer Docker

Depuis la racine du projet :

```bash
docker compose up --build
```

### 3. Ouvrir l'application

BlindUp sera accessible sur :

```text
http://127.0.0.1:8500/
```
