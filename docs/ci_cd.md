# CI/CD de la cible Electron

**État actuel** — Les workflows Python testent `dev` et `main` sur Ubuntu. Python Semantic Release crée les versions et tags `v<version>` à partir de `main`. Les procédures suivantes s’appliquent après validation de la documentation et lors de la construction du prototype.

| Pipeline | Déclenchement | Résultat |
| --- | --- | --- |
| Développement | Pull requests et pushes sur `dev` ou `main` | `npm ci`, lint, tests Node et tests d’intégration Electron. Captures et journaux en cas d’échec. La CI Python continue de servir de référence pendant la transition. |
| Installateurs de qualification | Déclenchement manuel avec une référence Git | Construction native, tests de démarrage du paquet, installateurs conservés comme artefacts CI et rapport de qualification. |
| Distribution | Tag de version `v<version>` issu de `main` | Fabriquer et vérifier les plateformes prévues pour cette livraison. Publier d’abord le DEB qualifié, puis ajouter les installateurs Windows et macOS lors de leurs livraisons respectives. |
| Site public | Livraison indépendante | Mettre à jour les liens de téléchargement vers les versions publiées et le tutoriel, puis vérifier les liens en HTTPS. Le guide VPS reste applicable au site. |

Utiliser `windows-2025` pour construire l’EXE x64, `ubuntu-24.04` pour le DEB et `macos-15` et `macos-15-intel` pour les DMG. Figer les labels et versions de l’outillage au démarrage du prototype. Une différence entre un runner et le bureau cible impose un essai du paquet sur ce bureau, notamment Windows 11 et Ubuntu 26.04. Si le runner Intel devient indisponible, déplacer le job vers un Mac Intel pris en charge et documenter le changement. [Runners GitHub](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) · [Déploiement du site](deploiement-site.md)

Pour une version publique, joindre les installateurs avec la version, le système et l’architecture dans leur nom. Générer `SHA256SUMS` après signature et notarisation et joindre les notices, licences et éventuelles sources ou instructions de reconstruction exigées pour les dépendances distribuées. Contrôler que les noms, sommes, signatures et architectures des fichiers publiés correspondent à ceux du rapport. Publier d’abord un brouillon unique. Donner les droits d’écriture GitHub Releases et l’accès à la signature au seul job autorisé, hors workflows de pull requests. [Publication GitHub avec Forge](https://www.electronforge.io/config/publishers/github)

Garder un seul mécanisme de création du tag et la convention de version actuelle. Faire correspondre la version de l’application Electron au tag utilisé pour constituer les artefacts. Retarder la publication et les liens publics de la plateforme concernée si sa qualification, sa signature ou un contrôle d’intégrité échoue. Les versions antérieures et les journaux de construction restent consultables. Traiter les retours via les issues, avec version, système et architecture, sans collecte automatique des données musicales.
