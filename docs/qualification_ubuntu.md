# Qualification hors ligne du DEB Ubuntu

Le jalon porte sur le prototype Electron amd64. La session Live Ubuntu Desktop sert de bureau de test propre. Les paquets sont fournis sur un disque virtuel en lecture seule et la VM démarre sans carte réseau. Aucun paquet du poste hôte n’est installé ni modifié.

## Artefacts d’essai

Référence de départ `443b9dc`. Les versions 0.1.0 et 0.1.1 datent du jalon du prototype. Les versions 0.1.2 et 0.1.3 embarquent le correctif décrit ci-dessous.

| Version | SHA-256 |
| --- | --- |
| 0.1.0 | `5b6bcf504c5d6b5e37b659f7c19ab298d6b52d122890362dd6a25d66ff1d4e88` |
| 0.1.1 | `2ec586f55051633b1e0212dfc7d2216561974dfecccaf2bd5c607485d637d219` |
| 0.1.2, correctif AppArmor | `8f72aa0a65f8a4b179a3f1c9b99172e6501eeefbff1efb4eb58d9cabad8cfc83` |
| 0.1.3, essai de mise à jour | `7532617fd14147f1946f7ecaccc165ce3b79c13825c939c9c79247057fb0783b` |

## Résultats

| Contrôle | Ubuntu 24.04.5 LTS x64 | Ubuntu 26.04.1 LTS x64 |
| --- | --- | --- |
| Installation de 0.1.0 via APT hors ligne | Réussie, zéro octet à télécharger. | Réussie, zéro octet à télécharger. |
| Lancement de 0.1.0 via l’entrée .desktop | Échec avec `Permission denied (13)` dans le sandbox Chromium. | L’essai via GTK n’a pas pu ouvrir l’affichage virtuel. |
| Installation de 0.1.2 et chargement du profil propre au paquet | Réussis. La restriction des espaces de noms était active et le reste. | Profil chargé. La restriction des espaces de noms était désactivée sur cette session Live et son réglage est resté inchangé. |
| Mise à jour 0.1.2 → 0.1.3 et conservation de la donnée témoin | Réussies avec un chemin témoin écrit dans le fichier d’état avant la mise à jour. | Version 0.1.3 installée et chemin témoin vérifié après la mise à jour. |
| Réinstallation, désinstallation et restauration de 0.1.3 | Réussies. La désinstallation retire l’entrée de menu, l’exécutable et le profil. Le chemin témoin est conservé. | Réussies avec les mêmes contrôles de désinstallation et de conservation. |
| Lancement hors ligne de 0.1.3 en mode sans affichage | Réussi. Le renderer indique 0.1.3 et affiche le dossier témoin. | Réussi, avec les mêmes contrôles de version et de dossier. |
| Processus principal unique et absence de port TCP en écoute | Vérifiés sur le paquet installé en mode sans affichage. | Vérifiés sur le paquet installé en mode sans affichage. |
| Clic dans le menu GNOME et dialogue natif | À vérifier sur un bureau fonctionnel. GNOME a affiché son écran d’erreur dans la VM. | À vérifier sur un bureau fonctionnel. La session Wayland de la VM ne fournissait pas d’affichage utilisable. |

Sur Ubuntu 24.04, un premier essai avec `apt-get --no-download install /chemin/paquet.deb` a été rejeté par APT. La commande standard `apt-get install /chemin/paquet.deb` a réussi dans la même VM isolée, sans télécharger de dépendance.

Le correctif installe un profil AppArmor pour le seul exécutable `/usr/lib/blind-up-desktop/blind-up-desktop`. Le profil autorise les espaces de noms nécessaires au sandbox Chromium, sans changer le réglage global d’Ubuntu ni désactiver le sandbox Electron. [Notes de version Ubuntu 24.04](https://documentation.ubuntu.com/release-notes/24.04/#unprivileged-user-namespace-restrictions)

Le parcours graphique doit encore être rejoué sur les deux bureaux. Le fichier d’état a été préparé par le test pour vérifier sa conservation pendant le cycle de paquets. Le choix du dossier via le dialogue natif reste à vérifier. Les journaux d’essai sont disponibles localement sous `desktop/out/ubuntu-qualification/`.
