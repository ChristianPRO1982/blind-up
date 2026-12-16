# Roadmap de la refonte Electron

**Priorité de livraison** — Développer et livrer d’abord sur Ubuntu x64. Qualifier le DEB du prototype avant de porter le jeu. Windows et macOS arrivent après la première livraison Linux.

Chrome et Firefox servent à consulter la version web actuelle et à comparer l’interface. Pour valider le jeu Electron, utiliser son Chromium embarqué et le DEB installé.

- [x] **1. Audit et revue de la cible**
  La revue de l’[audit](migration_electron.md), de l’[architecture](architecture_overview.md) et des décisions ouvertes a fixé le [périmètre du prototype](packaging.md#périmètre-du-prototype).
- [x] **2. Prototype Electron minimal sur Ubuntu**
  Le [prototype Electron](../desktop/README.md) et deux DEB amd64 (0.1.0 et 0.1.1) ont été produits. Les exécutables extraits ont été testés avec le dossier témoin.
- [ ] **3. Qualification du DEB sur Ubuntu**
  Passer le [scénario hors ligne](testing_strategy.md#qualification-des-installateurs) sous Ubuntu 24.04 et 26.04 x64. Vérifier l’installation, le lancement depuis le menu et la conservation du dossier lors de la mise à jour. Corriger les problèmes d’installation Ubuntu avant de porter le jeu.
- [ ] **4. Qualification audio**
  Tester le protocole local, la lecture et les tags sur les paquets. Décider du retrait ou du maintien des exécutables audio, usage par usage.
- [ ] **5. Reprise de l’interface**
  Capturer la référence puis reprendre l’accueil, le scan, les tags, l’éditeur et le lecteur en HTML, CSS et JS.
- [ ] **6. SQLite et services**
  Valider le pilote sur les paquets. Implémenter les repositories, les migrations de la base neuve et les opérations locales.
- [ ] **7. Parcours de jeu**
  Relier la bibliothèque, l’éditeur et le lecteur via IPC. Valider les deux modes dans l’application installée.
- [ ] **8. Compatibilité des échanges**
  Vérifier les deux parcours JSON v1, les entrées absentes et la réassociation dans une nouvelle bibliothèque.
- [ ] **9. Non-régression**
  Passer les suites et la qualification finale du jeu installé sous Ubuntu 24.04 et 26.04 x64.
- [ ] **10. Première livraison Linux**
  Publier le DEB qualifié, sa somme de contrôle et ses notices dans GitHub Releases. Mettre à jour la vitrine et publier le tutoriel Ubuntu.
- [ ] **11. Portage et livraison Windows**
  Utiliser le [workflow de fabrication](../.github/workflows/desktop-prototype.yml) pour produire les EXE x64. Vérifier l’installation, la mise à jour et les parcours du jeu sur Windows 11, puis publier le paquet qualifié.
- [ ] **12. Portage et livraison macOS**
  Produire les DMG Intel et Apple Silicon. Vérifier l’installation, la mise à jour et les parcours du jeu sur les deux architectures. Signer et notariser les livrables avant publication.

## Décisions à valider

- [ ] **Jalon 3.** Confirmer les bureaux Ubuntu 24.04 et 26.04 disponibles. Valider Forge pour le DEB après les essais.
- [ ] **Jalons 4 et 6.** Décider du maintien des outils audio après les essais sur Ubuntu. Valider ensuite `node:sqlite` ou son pilote de repli sur la base Electron.
- [ ] **Jalons 11 et 12.** Confirmer les bureaux Windows et macOS, les versions macOS à prendre en charge et les moyens de signature. macOS 15 et 26 restent les versions de départ envisagées. Valider Forge et rejouer les essais audio et SQLite sur chaque nouvelle cible.

La base Electron sera neuve. La compatibilité obligatoire porte sur les anciens JSON d’échange. Les règles et la charte du jeu Python restent les références fonctionnelles et visuelles.
