# Reprendre le développement de BLIND UP

## Point de départ

Le commit `1e76bfc` sur `dev` contient le premier paquet autonome Linux. Le site public et l’application locale sont deux livrables distincts. Le site présente le logiciel, propose le paquet lorsqu’il est disponible et contient une page de tutoriels en travaux. Le jeu tourne sur l’ordinateur de l’animateur. La musique, les pochettes, les parties et les données utilisateur restent en local.

| Usage | Adresse | Démarrage |
| --- | --- | --- |
| Jeu en Docker de développement | `http://127.0.0.1:8500/` | Copier `docker-compose.dev.yml` dans `docker-compose.yml`, régler `.env`, puis lancer `docker compose up -d`. |
| Aperçu du site | `http://127.0.0.1:8080/` | Ajouter `COMPOSE_PROFILES=site` au `.env` de développement et lancer `docker compose up -d --build blind-up-site`. |
| Jeu installé depuis le `.deb` | `http://127.0.0.1:8501/` | Ouvrir **BLIND UP** dans le menu des applications. Le lanceur propose le dossier de musique au premier démarrage. |
| Site sur le VPS | `https://blind-up.carthographie.fr/` | Copier `docker-compose.prod.yml` dans `docker-compose.yml` sur le VPS et suivre le [guide Traefik](deploiement-site.md). |

## Sur le nouveau PC

1. Récupérer le dépôt et se placer sur `dev`. Recréer le `.env` local à partir de `.env.example` si le Docker de développement est utile. Les chemins de l’ancien PC peuvent différer.
2. Récupérer les fichiers de livraison de l’ancien PC ou les reconstruire avec le [guide du paquet Linux](paquet-linux.md). `dist/`, `downloads/` et `.env` sont ignorés par Git. Une copie du dépôt ne transporte donc que les sources, pas le `.deb` ni les données utilisateur. Les anciens journaux de test dans `/tmp` sont temporaires.
3. Pour reprendre des parties personnelles, copier les données de l’application installée après l’avoir quittée. Les réglages sont dans `~/.config/blind-up` et la base et les médias dans `~/.local/share/blind-up`, sauf surcharge des variables XDG. Le volume `blindup-data` du Docker de développement est indépendant. Adapter le chemin de la bibliothèque si elle a changé de place et s’assurer que les fichiers sont accessibles avant de rescanner.

## Prochaine étape — valider le paquet sur un vrai bureau Ubuntu

L’installation, le choix du dossier, le scan MP3 et FLAC, les pochettes et la persistance ont déjà été testés sur Ubuntu 24.04 et 26.04 dans des conteneurs sans réseau avec un affichage virtuel. Une partie complète a aussi été testée dans Chrome, et les 111 tests Python passent. La validation depuis le menu d’un bureau Ubuntu réel reste à faire.

- Sur un PC Ubuntu 24.04 ou 26.04 `amd64`, avec un navigateur installé, vérifier la somme SHA-256 du paquet. Couper Internet, installer le `.deb`, puis ouvrir l’application depuis le menu système.
- Choisir un dossier de musique, scanner ses titres, vérifier une pochette, préparer un extrait avec WaveSurfer et jouer une partie. Quitter, relancer et retrouver la partie. Réinstaller le paquet et vérifier que le dossier et la partie sont toujours là.
- Si un défaut apparaît, l’investiguer en priorité dans le [lanceur Linux](../packaging/linux/launcher.py) ou la [recette du paquet](../packaging/linux/Dockerfile). Relancer le scénario hors ligne et la suite de tests après correction.

## Après validation — publier et documenter

1. Vérifier la mise en ligne du site derrière Traefik sur le VPS. Le dépôt fournit la stack. Le déploiement effectif reste à confirmer.
2. Publier le `.deb` validé sous `downloads/blind-up-linux-amd64.deb` pour activer le bouton. Au même moment, rendre la somme SHA-256 et l’archive des sources FFmpeg accessibles et les lier depuis la zone de téléchargement avec la mention de licence. La configuration Nginx autorise actuellement uniquement le `.deb` dans `downloads/`. Ajouter des routes exactes pour ces deux fichiers avant la publication et conserver le répertoire sans index public. Vérifier les fichiers reçus en HTTPS. [Guide de déploiement](deploiement-site.md)
3. Écrire le premier tutoriel à partir de l’installation vérifiée, jusqu’au lancement d’une première partie. Traiter la fenêtre PWA sur `localhost` et la version macOS ensuite.
