# Paquet autonome BLIND UP pour Linux

> Ce guide couvre le paquet Python introduit dans `1e76bfc`. La [qualification des futurs installateurs Electron](packaging.md) suit une procédure distincte.

Le paquet `.deb` cible Ubuntu 24.04 et 26.04 sur PC Intel ou AMD 64 bits, avec un environnement de bureau et un navigateur déjà installés. Il contient Python, FastAPI, les outils FFmpeg et les ressources de l’éditeur audio. Docker sert à construire le paquet depuis le dépôt.

## Construire le paquet

Depuis la racine du dépôt :

```bash
docker build --platform linux/amd64 --target artifacts \
  --output type=local,dest=dist -f packaging/linux/Dockerfile .
```

La construction produit le paquet `dist/blind-up-linux-amd64.deb`, sa somme SHA-256 et `dist/blind-up-ffmpeg-source.tar.xz`. L’archive FFmpeg associe les sources amont exactes au script qui produit les binaires du paquet. Garde le `.deb` dans `dist/` pendant les essais. Pour le publier, suis le [guide du site](deploiement-site.md) et rends l’archive source accessible à côté du téléchargement avec la mention FFmpeg et sa licence. [Guide FFmpeg](https://ffmpeg.org/legal.html)

## Installer et lancer BLIND UP

Depuis le dossier où se trouvent le paquet et sa somme :

```bash
sha256sum -c blind-up-linux-amd64.deb.sha256
sudo dpkg -i ./blind-up-linux-amd64.deb
```

Ouvre **BLIND UP** dans le menu des applications. Au premier lancement, choisis le dossier où se trouvent tes morceaux. Le lanceur ouvre le jeu dans le navigateur à l’adresse `http://127.0.0.1:8501/`. Le bouton **Quitter** dans la fenêtre BLIND UP ferme le serveur local. Rouvrir l’application pendant qu’elle tourne affiche son accueil dans le navigateur, sans relancer le serveur.

Le réglage du dossier se trouve dans `$XDG_CONFIG_HOME/blind-up/settings.json`, par défaut `~/.config/blind-up/settings.json`. La base et les médias gérés par l’application se trouvent dans `$XDG_DATA_HOME/blind-up`, par défaut `~/.local/share/blind-up`. Si le dossier de musique devient inaccessible, le lanceur demande un nouveau dossier. Réinstaller le paquet préserve ces répertoires utilisateur. La base du conteneur de développement utilise son propre volume.

## Reprendre une installation Python

Les artefacts dans `dist/` ou `downloads/` et le fichier `.env` sont hors Git. Pour reprendre une installation Python sur un autre PC, quitte BLIND UP, puis copie les réglages de `~/.config/blind-up` et les données de `~/.local/share/blind-up`, sauf si les variables XDG définissent d’autres emplacements. Le volume `blindup-data` du Docker de développement est indépendant. Vérifie le nouvel emplacement de la bibliothèque avant de rescanner.

## Valider une version avant publication

Les essais historiques ont couvert l’installation, le choix du dossier, le scan MP3 et FLAC, les pochettes et la persistance dans des conteneurs Ubuntu 24.04 et 26.04, hors réseau et avec affichage virtuel. Une partie complète a aussi été essayée dans Chrome et 111 tests Python ont été annoncés comme réussis. La validation depuis le menu d’un bureau Ubuntu réel reste à confirmer.

Sur un bureau Ubuntu pris en charge, coupe Internet et installe le paquet. Ouvre BLIND UP depuis le menu, choisis un dossier et scanne des fichiers MP3 et FLAC, dont un titre avec pochette. Prépare un extrait, joue une partie, puis retrouve-la après avoir quitté et rouvert BLIND UP. Recommence après une réinstallation du paquet pour vérifier que les réglages et la partie sont toujours accessibles.
