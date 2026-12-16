# Prototype Electron de BLIND UP

Le prototype ouvre une fenêtre locale et permet de choisir un dossier. Il mémorise uniquement le chemin choisi dans `prototype-state.json`, dans le dossier utilisateur de `blind-up-desktop`. L’exécutable affiche sa version pour rendre un changement de paquet visible.

## Développement

Depuis `desktop/`, avec Node.js 24 et npm disponibles sur la machine de construction.

```sh
npm ci
npm test
npm start
```

Le premier lancement ou build de développement peut télécharger Electron. Les installateurs embarquent Electron. Les icônes sont produites à partir des ressources de marque existantes dans le dépôt.

## Fabrication

Sur chaque système de construction, utiliser l’architecture native et les [outils de packaging](../docs/packaging.md). Depuis `desktop/` dans une copie de travail propre, définir la version souhaitée, fabriquer le paquet puis le recueillir avec sa somme SHA-256.

```sh
npm version 0.1.0 --no-git-tag-version --allow-same-version
npm run make
node scripts/collect-installer.mjs
```

Pour la seconde version d’essai, utiliser `0.1.1` dans une autre copie de travail. Cette précaution évite de mélanger les sorties de Forge. Les livrables et leurs sommes sont dans `out/qualification/`. Le [workflow GitHub Actions](../.github/workflows/desktop-prototype.yml) construit les deux versions sur la matrice native et dépose les installateurs en artefacts de CI.

Le [scénario de qualification hors ligne](../docs/testing_strategy.md#qualification-des-installateurs) s’applique aux installateurs. Le lancement depuis `npm start` sert au développement.
