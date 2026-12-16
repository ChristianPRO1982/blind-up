# Déployer le site public de BLIND UP

Le site sert l’accueil, la page des tutoriels en travaux et le téléchargement. Le logiciel BLIND UP fonctionne sur l’ordinateur de l’animateur, où sont stockées la musique et les parties. Le [README du projet](../README.md#développer-et-lancer-le-logiciel-en-local) décrit son lancement en développement local.

## Construire l’image

Depuis la racine du dépôt, construis une image versionnée du site. Utilise une étiquette différente à chaque livraison.

```sh
docker build -t carthographie/blind-up:site-1.3.0 .
```

Rends l’image disponible sur le VPS via ton registre habituel ou crée une archive locale.

```sh
docker save -o blind-up-site-1.3.0.tar carthographie/blind-up:site-1.3.0
```

Après avoir transféré cette archive sur le VPS, charge l’image avec `docker load -i blind-up-site-1.3.0.tar`. Cette archive est destinée au VPS. Le paquet proposé aux visiteurs est le fichier `.deb` décrit plus bas.

## Installer la stack sur le VPS

Dans `opt/stacks/apps/blind-up`, place `docker-compose.prod.yml` et `.env.prod.example`. Copie la variante de production dans le fichier actif, puis crée le dossier destiné aux paquets publics.

```sh
cp docker-compose.prod.yml docker-compose.yml
mkdir -p downloads
```

Si `.env` n’existe pas encore, crée-le avec `cp .env.prod.example .env`. Si tu réutilises un fichier issu de l’ancienne configuration, supprime sa ligne `COMPOSE_FILE`.

Dans `.env`, renseigne l’image disponible sur le VPS dans `BLIND_UP_IMAGE`. `BLIND_UP_DOMAIN` vaut `blind-up.carthographie.fr` dans l’exemple. Fais pointer son DNS vers le VPS et vérifie que le réseau Docker externe `proxy` de Traefik existe.

```sh
docker network inspect proxy
docker compose config --quiet
docker compose up -d
docker compose ps
```

Traefik assure le HTTPS via `websecure` et `letsencrypt`, puis route les requêtes vers le port `8080` de Nginx sur le réseau `proxy`. Le conteneur ne nécessite aucun port publié sur l’hôte. Vérifie que l’accueil et `/tutoriels.html` répondent en HTTPS avant d’annoncer la mise en ligne.

## Téléchargement actuel et transition vers Electron

Le déploiement effectif sur le VPS reste à confirmer. Le mécanisme ci-dessous concerne le paquet Python. Pour Electron, le site doit relier les installateurs qualifiés et leurs sommes de contrôle dans [GitHub Releases](ci_cd.md).

### Publier le paquet Linux Python

L’accueil affiche « Bientôt disponible » tant que le paquet est absent. Une fois le paquet autonome construit et testé, dépose-le dans `downloads/blind-up-linux-amd64.deb` avec des droits de lecture pour Nginx, par exemple `0644`. Place le fichier complet sous son nom final par renommage pour éviter un téléchargement partiel pendant un transfert.

Le dossier est monté en lecture seule. La présence du fichier à ce nom active le lien à la requête suivante, sans reconstruire ni redémarrer le site. Vérifie le téléchargement en HTTPS en comparant la somme SHA-256 du fichier reçu à celle du paquet publié. Le paquet reste un livrable distinct de l’image publique.

Avant de publier ce paquet, prévoir aussi la somme SHA-256, l’archive source FFmpeg et la mention de licence décrites dans le [guide du paquet Python](paquet-linux.md). La configuration Nginx actuelle autorise uniquement la route du `.deb`. Pour héberger ces deux fichiers à côté du paquet, ajouter leurs routes exactes sans activer l’index du répertoire.
