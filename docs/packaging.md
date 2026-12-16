# Installation et distribution Electron

**Statut** — Matrice convenue par famille de système et architecture. macOS 15 et 26 sont les versions proposées pour la qualification. Les cases n’ont pas encore été testées.

| Bureau de qualification | Architecture | Artefact attendu |
| --- | --- | --- |
| Windows 11 | x64 | `.exe` autonome, Squirrel.Windows |
| Ubuntu 24.04 LTS | x64 / amd64 | `.deb`, maker DEB |
| Ubuntu 26.04 LTS | x64 / amd64 | Le même `.deb` que pour Ubuntu 24.04 |
| macOS 15 et 26 | Apple Silicon / arm64 | `.dmg` arm64 contenant l’application |
| macOS 15 et 26 | Intel / x64 | `.dmg` x64 contenant l’application |

Publier un seul installateur par système et architecture, disponible depuis le site après qualification. L’application inclut Electron et ses dépendances et fonctionne sans installation manuelle de Python, Node.js, Docker, FFmpeg ou d’un navigateur. Windows et Linux ARM64, AppImage et MSI ne font pas partie de la livraison initiale. WiX MSI est le repli si une contrainte Windows empêche la qualification du `.exe`. [Squirrel.Windows](https://www.electronforge.io/config/makers/squirrel.windows) · [DEB](https://www.electronforge.io/config/makers/deb) · [DMG](https://www.electronforge.io/config/makers/dmg) · [WiX MSI](https://www.electronforge.io/config/makers/wix-msi)

## Épreuve du prototype

Construire un prototype avec une fenêtre locale et une icône, un dialogue natif de sélection de dossier et une donnée témoin sauvegardée. Produire deux versions successives à partir d’une identité d’application constante. La deuxième doit retrouver la donnée témoin. Exécuter le [scénario d’installation complet](testing_strategy.md#qualification-des-installateurs) sur des bureaux propres. Un démarrage depuis le code source ou un test d’exécutable décompressé ne valide pas l’installateur.

### Contraintes par plateforme

- **Windows.** Construire le `.exe` sur Windows et vérifier l’installation par utilisateur, le raccourci, la mise à jour par réinstallation et la suppression du raccourci. Les fichiers Squirrel `.nupkg` et `RELEASES` servent au mécanisme de mise à jour et ne sont pas requis pour l’installation manuelle prévue. Pour la publication, signer l’exécutable de l’application et l’installateur avec une identité approuvée et horodatée. Vérifier la réaction de SmartScreen avec un fichier téléchargé. La réputation peut prendre du temps même après signature. Le coût dépend du fournisseur et de l’éligibilité de l’éditeur. [Signature Windows avec Forge](https://www.electronforge.io/guides/code-signing/code-signing-windows) · [Options de signature Windows](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)
- **Ubuntu.** Construire sur Ubuntu 24.04 avec `fakeroot` et `dpkg`. Examiner les dépendances déclarées et vérifier leur résolution sur une installation bureau standard des deux versions. Tester les bibliothèques système, l’icône, le menu d’applications et le démarrage avec le sandbox actif. Si un paquet indispensable manque hors ligne sur un bureau standard, corriger la livraison ou le choix de dépendance avant le portage du jeu. Documenter les droits administrateur requis pour le `.deb`. [Prérequis du maker DEB](https://www.electronforge.io/config/makers/deb#requirements)
- **macOS.** Construire deux images sur des runners natifs. Vérifier le transfert dans Applications, le lancement depuis le Finder, l’accès au dossier choisi et la réinstallation sur les deux architectures. Signer avec Developer ID, faire notariser le livrable présenté au public et y agrafer le ticket. Tester Gatekeeper après téléchargement sur une machine propre, y compris lors du premier lancement hors ligne. Apple affiche 99 USD par an pour son Developer Program, avec un tarif local selon le pays. [Signature et notarisation avec Forge](https://www.electronforge.io/guides/code-signing/code-signing-macos) · [Adhésion Apple](https://developer.apple.com/help/account/membership/program-enrollment/)

Les essais internes peuvent commencer avec un artefact de développement. Un contournement de SmartScreen ou de Gatekeeper ne qualifie pas le parcours normal. Si la signature est nécessaire pour passer la qualification sur une cible, obtenir l’identité de signature correspondante avant de considérer le jalon acquis. Les installateurs publics et leurs licences sont publiés ensemble selon la [procédure CI/CD](ci_cd.md).
