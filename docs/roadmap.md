# Roadmap de la refonte Electron

**Priorité convenue** — Qualifier les installateurs Windows, Linux et macOS avant de porter le jeu. La mission actuelle s’achève avec la préparation et la revue de la documentation.

- [ ] **1. Audit et revue de la cible**
  Relire l’[audit](migration_electron.md), l’[architecture](architecture_overview.md) et les décisions ouvertes. Valider le périmètre du prototype.
- [ ] **2. Prototype Electron minimal**
  Une fenêtre Chromium, un dialogue de dossier et une donnée témoin. Préparer deux versions installables pour tester la mise à jour.
- [ ] **3. Qualification des installateurs**
  Passer le [scénario hors ligne](testing_strategy.md#qualification-des-installateurs) sur toute la matrice. Si une cible échoue, résoudre le problème de fabrication ou d’installation avant de porter les écrans ou la logique du jeu.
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
  Passer les suites et la qualification finale complète sur la matrice, avec les paquets signés sur les plateformes concernées.
- [ ] **10. Publication**
  Publier installateurs, sommes de contrôle et notices dans GitHub Releases. Mettre à jour la vitrine et publier le tutoriel d’installation et de première partie.

## Décisions à valider

- [ ] Confirmer macOS 15 et 26 comme versions de qualification et disposer des bureaux Intel et Apple Silicon correspondants. Les autres cibles convenues sont Windows 11 x64 et Ubuntu 24.04 et 26.04 x64.
- [ ] Préciser le titulaire des identités de signature, le budget et la disponibilité des comptes de publication. Valider Forge après les essais d’installation.
- [ ] Valider `node:sqlite` et les bibliothèques audio après essais. Tout maintien d’un exécutable audio doit être motivé par un usage et une régression constatée.

La base Electron sera neuve. La compatibilité obligatoire porte sur les anciens JSON d’échange. Les règles et la charte du jeu Python restent les références fonctionnelles et visuelles.
