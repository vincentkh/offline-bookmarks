# Favoris

Une page de favoris en cartes, façon start.me, qui marche hors ligne sur PC et sur téléphone.
Aucune dépendance, aucun serveur à faire tourner : de simples fichiers statiques.

- Des **pages** (Perso, Pro…) découpées en **colonnes** de **cartes**, chaque carte contient des liens.
- **Glisser-déposer** des liens d'une carte à l'autre, et des cartes d'une colonne à l'autre.
  Sur PC, on attrape un lien par son icône (ou l'espace libre à côté de son titre) : appuyer sur
  le titre et glisser **sélectionne son texte**, sans ouvrir le lien ; un simple clic l'ouvre.
  En mode édition, on attrape un lien n'importe où.
  Sur téléphone : appui long, puis glisser. Lâcher un élément sur l'onglet d'une page l'y envoie
  (ou le survoler un instant pour ouvrir la page et le placer précisément).
- **Renommer un lien sur place**, sans passer en mode édition : le crayon qui apparaît au survol
  (PC), un appui long relâché sans bouger (téléphone) ou F2 sur un lien sélectionné au clavier.
  Entrée ou un clic ailleurs enregistre, Échap annule, « ⋯ » ouvre la fiche complète du lien
  (adresse, icône, carte). Un titre vidé reprend le nom du site.
- **Réglages par carte** : taille des icônes, taille du texte, affichage en liste ou en grille.
- **Cartes d'événements** : des dates à ne pas oublier (astreinte, mise en production…), avec une
  notification la veille et le jour même, même appli fermée (voir « Rappels des événements »).
- **Partager → Favoris** sur Android pour ajouter un lien depuis n'importe quelle appli.
- **Fond d'écran** : une couleur ou une image, comme sur start.me.
- **Synchronisation** facultative entre appareils, page par page, chiffrée, via un dépôt GitHub privé.
- Recherche dans tous les liens, thème clair / sombre, export et import en fichier.

## Fichiers

| Fichier                 | Rôle                                                                  |
| ----------------------- | --------------------------------------------------------------------- |
| `index.html`            | la page                                                               |
| `app.js`                | toute la logique (affichage, glisser-déposer, import, export)        |
| `sync-core.js`          | synchronisation : chiffrement, échanges avec GitHub, fusion           |
| `tests/`                | tests de la synchronisation (`npm test`, Node 20 ou plus)             |
| `styles.css`            | l'apparence, téléphone compris                                        |
| `sw.js`                 | le service worker : garde l'appli et les icônes pour le hors ligne, montre les rappels des événements |
| `manifest.webmanifest`  | rend l'appli installable (écran d'accueil, fenêtre à part)            |
| `icons/`                | l'icône de l'appli                                                    |

## Mettre l'appli en ligne (une seule fois)

Le téléphone doit ouvrir l'appli une première fois depuis une adresse en **HTTPS** pour pouvoir
l'installer et l'utiliser hors ligne. GitHub Pages le fait gratuitement :

1. Créer un dépôt sur GitHub (par exemple `offline-bookmarks`) et y mettre le contenu de ce dossier.
   Sur un compte gratuit, GitHub Pages demande un dépôt public : seul le code y est visible,
   **jamais vos favoris**, qui restent sur vos appareils.
2. Dans le dépôt : **Settings → Pages → Build and deployment**, source **Deploy from a branch**,
   branche `main`, dossier `/ (root)`, puis **Save**.
3. Après une minute, l'appli est à l'adresse `https://<votre-compte>.github.io/offline-bookmarks/`.

Tout autre hébergement statique en HTTPS convient aussi (un NAS, Netlify, Cloudflare Pages…).

## L'installer

- **Téléphone Android (Chrome)** : ouvrir l'adresse, menu ⋮ → **Installer l'application**
  (ou **Ajouter à l'écran d'accueil**). Elle s'ouvre ensuite comme une appli, même sans réseau.
- **iPhone (Safari)** : bouton Partager → **Sur l'écran d'accueil**.
- **PC (Chrome, Edge)** : l'icône d'installation dans la barre d'adresse, ou simplement un favori
  vers l'adresse.

## Récupérer ses favoris start.me

1. Sur start.me : icône du compte (en haut à droite) → **Account details** → **Data** → **Exports**.
   Cocher les pages à exporter, cliquer **Export** (en haut à droite) puis **Export bookmarks**.
   Un onglet **My exports** s'ouvre : le lien de téléchargement du fichier HTML y apparaît quand
   l'export est prêt.
2. Dans Favoris : menu ⋮ → **Importer un fichier…** et choisir ce fichier (ou le déposer sur la page).

Chaque page start.me devient une page, chaque widget une carte, avec le même nombre de colonnes
(6 au plus ; l'export ne contient pas leur largeur). start.me liste les widgets colonne par colonne sans dire où chaque colonne s'arrête :
l'import coupe la liste là où les colonnes ont les hauteurs les plus proches, ce qui retrouve en
général la disposition d'origine ; sinon, il suffit de glisser les cartes. Les pages d'exemple
Perso et Pro, si elles n'ont jamais été modifiées, peuvent être retirées au passage (case cochée
par défaut). Les widgets de notes et de tâches ne font pas partie de l'export start.me.
Un export de favoris de navigateur (Chrome, Firefox) s'importe de la même façon.

## Utilisation

- **Ouvrir un lien** : un clic (il s'ouvre dans un nouvel onglet). Le survol d'un lien affiche son
  titre, son adresse et sa date d'ajout.
- **Mode édition** : le crayon en haut (ou la touche `E`). Toucher un lien ouvre sa fiche
  (adresse, titre, carte, icône personnalisée, date d'ajout, suppression) ; toucher le titre d'une carte ouvre
  ses réglages. Des boutons « Ajouter un lien » et « Nouvelle carte » apparaissent.
- **Longues cartes** : au-delà de 30 liens, une carte n'affiche que les 30 premiers ;
  « Afficher les N autres liens », sous la liste, montre le reste, et « Masquer les N derniers
  liens », au même endroit, la raccourcit de nouveau. Plier puis déplier la carte, ou recharger
  l'appli, la ramène aussi à 30. Un lien lâché après le 30e est affiché quand même.
- **Plier / déplier une carte** : un clic sur son titre (ou sur la flèche). En mode édition, le
  titre ouvre plutôt les réglages de la carte.
- **Ajouter un lien à une carte** : le **+** dans l'en-tête de la carte ouvre « Ajouter un lien »
  avec cette carte déjà choisie. Un nouveau lien arrive **en haut** de la carte ; c'est aussi le
  cas d'un lien envoyé vers une autre carte depuis sa fiche, lâché sur une carte repliée ou sur un
  onglet, ou restauré depuis les archives. Sur PC, les boutons + ✎ ⋯ d'une carte apparaissent au survol ;
  sur téléphone, ils sont toujours visibles.
- **Modifier une seule carte** : le crayon d'une carte (visible au survol sur PC, toujours sur
  téléphone) passe cette carte seule en mode édition : toucher un de ses liens ouvre sa fiche, son
  titre ouvre ses réglages, et « Ajouter un lien » apparaît. Re-toucher le crayon (ou Échap) pour
  terminer.
- **Archivage automatique d'une carte** : bouton ⋯ de la carte → **Paramètres…** →
  « Archiver les liens ajoutés depuis plus de N jours » (N au choix, de 1 à 3650). Les liens plus
  anciens quittent la carte et passent dans ses archives : bouton ⋯ → **Liens archivés (N)…** pour
  les voir, les ouvrir, les **restaurer** (ils reviennent en haut de la carte, avec la date du jour) ou les supprimer.
  La recherche les retrouve aussi, avec la mention « (archives) ». Chaque lien garde sa date d'ajout ;
  à l'import d'un export start.me ou de navigateur, c'est la date d'origine (`ADD_DATE`) ; un lien
  sans date compte à partir du jour où l'archivage est activé. L'archivage se fait à l'ouverture de
  l'appli, au retour sur l'appli et toutes les heures ; il est sauvegardé et synchronisé.
- **Ouvrir tous les liens d'une carte** : bouton ⋯ de la carte → **Ouvrir les … liens** (au plus les
  50 premiers ; les adresses de courriel sont ignorées). Les navigateurs n'ouvrent qu'un onglet par
  clic tant que le site n'a pas le droit d'ouvrir des pop-ups : l'appli explique alors comment
  l'autoriser, puis ouvre les liens restants.
- **Paramètres d'une carte** (titre, tailles, liste ou grille, archivage) : bouton ⋯ de la carte →
  **Paramètres…**. Les curseurs s'appliquent en direct ; « Appliquer ces réglages à toute la page »
  les recopie sur les autres cartes.
- **Pages** : le `+` à côté des onglets en crée une (ou menu ⋮ → **Nouvelle page**) ;
  menu ⋮ → **Supprimer la page « … »…** supprime la page affichée, après confirmation
  (« Annuler » dans la notification pour revenir en arrière) ; si c'était la dernière, une page
  vide la remplace ; double-clic sur un onglet (ou menu ⋮ → **Page : nom et colonnes…**) pour la renommer,
  changer son nombre de colonnes ou la déplacer.
- **Largeur des colonnes** : sur grand écran, en mode édition, une poignée apparaît entre deux
  colonnes ; la faire glisser élargit l'une et rétrécit l'autre (au clavier : Tab jusqu'à la
  poignée, puis ← →). Double-clic sur une poignée, ou **Largeurs égales** dans la fiche de la page,
  pour revenir à des colonnes égales. Si l'écran est trop étroit pour ces largeurs, les colonnes
  redeviennent égales et passent à la ligne ; changer le nombre de colonnes remet les largeurs à égalité.
- **Fond d'écran** : menu ⋮ → **Fond d'écran…** : aucun, une couleur, ou une image (choisie sur
  l'appareil, ou par son adresse web). Il ne fait pas partie des sauvegardes ; l'image reste
  disponible hors ligne. Avec la synchro, il est le même sur tous les appareils (voir plus bas).
- **Ajout rapide sur PC** : glisser une adresse depuis la barre du navigateur, ou un lien d'une
  page web, directement sur une carte.
- **Ajout rapide sur Android** : une fois l'appli installée, **Partager → Favoris** depuis Chrome
  ou une autre appli ouvre la fiche « Ajouter un lien » déjà remplie ; il reste à choisir la carte
  (la dernière utilisée est proposée). Un lien déjà enregistré est signalé. Marche aussi hors ligne.
  Si l'appli était installée avant cette fonction, Favoris peut mettre jusqu'à un jour à apparaître
  dans le menu Partager ; la désinstaller puis la réinstaller la fait apparaître tout de suite.
  Pas d'équivalent sur iPhone, Safari ne le permet pas aux applis web.
- **Recherche** : le champ au centre de la barre du haut (la loupe sur téléphone), ou la touche `/`,
  puis `↑` `↓` et `Entrée` pour ouvrir le lien choisi.
- **Doublons** : la fiche d'un lien prévient dès que l'adresse saisie est déjà enregistrée
  (« Déjà dans « Outils » (page Pro) »), sans empêcher de l'ajouter ; une adresse glissée depuis le
  navigateur aussi, avec « Annuler » dans la notification. Menu ⋮ → **Doublons…** liste les adresses
  enregistrées plusieurs fois, liens archivés compris : « Voir » montre le lien dans sa carte, la
  corbeille supprime un exemplaire (après confirmation). Deux adresses comptent comme identiques à
  http/https, « www. », majuscules et « / » final près.
- **Cartes d'événements** : **Nouvelle carte**, type **Événements**. Chaque événement a une date,
  un dernier jour facultatif (« Jusqu'au », pour une astreinte ou des congés) et une description.
  Ils sont triés par date, avec « Aujourd'hui », « En cours », « Demain » ou « Dans N j » ; repliée,
  la carte garde son compteur en couleur. Toucher un événement ouvre sa fiche (modifier, supprimer
  après confirmation). Le lendemain de son dernier jour, il passe dans bouton ⋯ → **Événements
  passés** : « Modifier » lui donne une nouvelle date (il revient dans la carte), la corbeille le
  supprime. Les rappels se règlent dans bouton ⋯ → **Rappels…** (voir plus bas). On ne peut pas
  glisser de lien dans une carte d'événements.
- **Lien d'ajout d'un événement** : une adresse comme
  `https://vincentkh.github.io/offline-bookmarks/?evenement=MEP%20v4.2&date=2026-12-20&fin=2026-12-27`
  ouvre la fiche « Nouvel événement » déjà remplie ; rien n'est ajouté avant **Ajouter**. `fin`
  (dernier jour) et `carte` (titre de la carte d'événements) sont facultatifs ; dates AAAA-MM-JJ ou
  JJ/MM/AAAA. Un événement identique déjà présent est signalé ; sans carte d'événements, une carte
  « Événements » est créée à l'ajout. Pratique pour qu'un assistant comme Claude prépare un
  événement : menu ⋮ → **Liens d'ajout pour Claude…** (ou bouton ⋯ d'une carte d'événements →
  **Liens d'ajout…**) montre des exemples et **Copier les consignes**, un texte à donner à Claude
  (ou à mettre dans ses instructions).
- **Lien d'ajout d'un ticket au backlog** : `…/offline-bookmarks/?backlog=<adresse du ticket>&titre=<description>`
  (valeurs encodées, adresse du ticket comprise) ouvre la fiche « Ajouter un lien » remplie, dans la
  carte **Backlog** ; rien n'est ajouté avant **Ajouter**. Claude rédige la description d'après le
  ticket, comme un titre de session, quand on lui dit que c'est pour le backlog (voir les consignes
  ci-dessus). `carte` (facultatif) choisit une autre carte de liens ; si la carte n'existe pas encore,
  elle est créée sur la page affichée au moment d'**Ajouter**. Un ticket déjà enregistré est signalé.
- **Liens d'ajout ouverts depuis une autre appli** (l'appli Claude…) : ils s'ouvrent dans un nouvel
  onglet du navigateur, pas dans Favoris installé (le système les confie au navigateur). Après
  **Ajouter** ou **Annuler**, cet onglet affiche « Ajouté dans Favoris ✓ » puis se ferme tout seul :
  la fenêtre Favoris déjà ouverte a les mêmes données et montre déjà l'ajout. Si le navigateur
  refuse de fermer l'onglet, il reste ouvert avec le message. Rien de tel dans l'appli installée.
- **Rien n'est supprimé sans confirmation** : un lien, un événement, une carte, une page, un lien archivé, ou
  toutes les pages lors d'un import « Tout remplacer ». Ensuite, le bouton « Annuler » de la
  notification revient encore en arrière.

## Sauvegarde et passage PC ↔ téléphone

Les favoris sont enregistrés **sur chaque appareil**, dans le stockage du navigateur, pour cette
adresse précise : le PC et le téléphone ont chacun leur copie, et `localhost` et `github.io` aussi.

- menu ⋮ → **Exporter une sauvegarde** crée un fichier `.json` complet (pages, colonnes, tailles).
- menu ⋮ → **Importer un fichier…** le relit : **Tout remplacer** (pour recopier un appareil sur
  l'autre) ou **Ajouter à mes pages**.
- **Exporter pour un navigateur** crée un fichier `.html` de favoris lisible par Chrome, Firefox ou start.me.

Effacer les données du site dans le navigateur efface aussi les favoris : gardez un export récent.

**Rappel de sauvegarde** : les pages qui n'existent que sur cet appareil (non synchronisées) ne sont
protégées que par un export. Si elles ont changé depuis le dernier export **Exporter une sauvegarde**
et que celui-ci date de plus de 14 jours (ou n'a jamais été fait), un message le rappelle à
l'ouverture, au plus une fois par jour : **Exporter**, ou **Plus tard** pour une semaine de répit.
Rien ne s'affiche si tout est synchronisé, ni pour les pages d'exemple jamais modifiées.

## Synchronisation entre appareils (facultative)

Seules les pages **cochées** sont synchronisées ; les autres ne quittent jamais l'appareil.
Les pages synchronisées sont **chiffrées sur l'appareil** (AES-256-GCM, clé tirée d'un mot de passe
de synchro par PBKDF2) puis rangées dans un seul fichier, `favoris-sync.json`, d'un dépôt GitHub
**privé**. GitHub ne voit qu'un contenu illisible.

Une seule fois, sur GitHub :

1. Créer un dépôt **privé** vide, par exemple `offline-bookmarks-data`.
2. Créer une clé d'accès : **Settings → Developer settings → Personal access tokens →
   Fine-grained tokens → Generate new token**. *Repository access* : **Only select repositories**,
   ce seul dépôt. *Permissions → Repository permissions* : **Contents : Read and write**. Choisir
   une durée de validité (il faudra la renouveler à l'expiration).

Puis sur chaque appareil : menu ⋮ → **Synchronisation…**, saisir le dépôt (`compte/nom`), la clé
d'accès et le mot de passe de synchro (le même partout ; le premier appareil le fait confirmer),
puis cocher les pages à synchroniser. Une page peut aussi être cochée dans sa fiche
(double-clic sur l'onglet). Un petit nuage marque les onglets des pages synchronisées.

- **Automatique** : à l'ouverture, quelques secondes après chaque modification, au retour sur
  l'appli, toutes les 5 minutes, et au retour du réseau. Hors ligne, les changements attendent.
- **Fusion** : les ajouts, suppressions et déplacements faits sur plusieurs appareils se combinent.
  Si le même élément est modifié des deux côtés entre deux synchros, la modification la plus
  récente l'emporte. Un élément supprimé d'un côté mais modifié de l'autre est gardé.
- **Décocher une page** la retire de la synchro : chaque appareil en garde sa copie.
  **Supprimer** une page synchronisée la supprime partout.
- Un appareil qui rejoint une synchro existante perd ses pages d'exemple jamais modifiées.
- La clé d'accès et la clé de chiffrement restent dans le navigateur de chaque appareil
  (IndexedDB) ; le mot de passe de synchro n'est enregistré nulle part. **Sans lui, le fichier sur
  GitHub est illisible**, mais chaque appareil garde ses pages.
- **Déconnecter cet appareil** (même fenêtre) efface la clé d'accès de l'appareil ; ses pages restent.
- Chaque synchro qui change quelque chose crée un commit dans le dépôt de données, avec le genre
  d'appareil (PC, téléphone…) dans son message.
- **Versions précédentes** (même fenêtre) : la liste de ces versions, des plus récentes aux plus
  anciennes. En choisir une montre ce qui a disparu depuis (pages, cartes, liens), avec **Remettre**
  à côté de chacun : l'élément revient à sa place d'alors, sur tous les appareils.
  **Revenir entièrement à cette version…** redonne aux pages synchronisées leur état de ce
  moment-là (après confirmation, avec « Annuler » ensuite) ; les pages non synchronisées ne changent
  pas. Une version chiffrée avec un autre mot de passe de synchro ne peut pas être lue.
- **Fond d'écran** : le dernier choisi, sur n'importe quel appareil, est repris par les autres.
  Une image choisie sur l'appareil est chiffrée et envoyée **une seule fois**, dans un fichier à
  part (`favoris-wallpaper-….json`, nommé d'après son contenu, au plus 10 Mo) ; l'ancienne image
  est retirée du dépôt quand on en change. Pour garder un fond propre à un appareil, décocher
  **Fond d'écran** dans sa fenêtre Synchronisation : il ne l'envoie plus et ne reçoit plus celui
  des autres.

## Rappels des événements

La veille d'un événement, une notification « Demain : … », puis le jour même « Aujourd'hui : … »
(pour une astreinte de plusieurs jours : la veille et le premier jour). Réglages : bouton ⋯ d'une
carte d'événements → **Rappels…**.

- **Favoris ouvert** : **Autoriser les notifications**, sur chaque appareil. Les rappels dus
  s'affichent à l'ouverture, au retour sur l'appli et toutes les 10 minutes, une fois chacun. Sans
  notifications, ils apparaissent en bas de l'écran de Favoris.
- **Même quand Favoris est fermé** : il faut la synchronisation, car c'est ton dépôt GitHub de
  synchro qui envoie les rappels, grâce à une tâche planifiée (GitHub Actions) :
  1. Sur chaque appareil : **Activer sur cet appareil** (les notifications sont demandées au besoin).
  2. Une seule fois : **Ouvrir GitHub avec le fichier prêt**, puis **Commit changes…** sur la page
     GitHub. Cela ajoute `.github/workflows/favoris-rappels.yml` au dépôt de synchro (la clé d'accès
     de l'appli n'a pas le droit d'écrire ce dossier). À défaut : **Copier le contenu**, puis dans
     le dépôt Add file → Create new file, ce nom de fichier, et coller.
  3. Pour essayer : dans le dépôt de synchro, onglet **Actions** → **Rappels Favoris** → **Run
     workflow**. Chaque appareil activé reçoit une notification (« rien de prévu » s'il n'a aucun
     rappel aujourd'hui).

  Chaque matin vers **7 h 45** (heure de l'appareil, été comme hiver ; GitHub retarde parfois ses
  tâches de quelques minutes à une heure), la tâche envoie une notification vide aux appareils
  activés qui ont un rappel ce jour-là. Réveillé, le service worker de l'appareil relit ses
  événements, et aussi le fichier synchronisé : un événement ajouté sur le PC est rappelé sur le
  téléphone même si Favoris n'y a pas été rouvert entre-temps (s'il est sur une page synchronisée).
  Deux exécutions par jour, environ une minute chacune : à peu près 60 minutes par mois sur les
  2 000 offertes par GitHub pour les dépôts privés.

  Ce que reçoit le dépôt, **en clair** : `favoris-push.json`, avec pour chaque appareil activé son
  genre (PC, téléphone…), son adresse de notification, son fuseau horaire et **les jours** où il a
  un rappel, jamais les descriptions ; et la clé qui signe les envois, qui ne permet que d'envoyer
  des notifications vides à ces appareils. `favoris-rappels.mjs` est le script de la tâche, écrit
  et tenu à jour par l'appli. **Désactiver ici** retire l'appareil de ce fichier.

  **Si rien ne s'affiche** : **Essayer** dit si Chrome a bien créé la notification (si oui, c'est le
  système qui ne la montre pas : regarder sa liste de notifications et ses réglages), et le bas de
  la fenêtre indique la version du service worker de l'appareil et son dernier réveil par la tâche
  GitHub (« jamais » : les envois n'arrivent pas jusqu'à l'appareil).

Une version plus ancienne de Favoris (19 ou avant), encore ouverte sur un appareil pendant la mise
à jour, ne montre pas les cartes d'événements mais ne peut pas effacer leurs événements de la synchro.
Sur iPhone, Safari n'affiche les notifications que pour une appli installée sur l'écran d'accueil.

## Icônes des sites

L'icône de chaque site est d'abord demandée directement au site (`/apple-touch-icon.png`, puis
`/favicon.ico`), sans service tiers. Une fois affichée, elle est gardée pour le hors ligne. Si un
site n'en fournit pas, une pastille avec son initiale la remplace ; on peut aussi indiquer
l'adresse d'une image dans la fiche du lien (« Icône personnalisée »).

Beaucoup de sites ne donnent pas leur icône à ces adresses (page de connexion, icône rangée
ailleurs). Menu ⋮ → **Icônes manquantes…** → **Activer** demande alors les icônes manquantes au
service d'icônes de **DuckDuckGo**, qui les trouve pour la plupart des sites publics. DuckDuckGo
voit le nom de domaine de ces liens (jamais l'adresse complète) ; les adresses internes (sans point,
adresses IP, `.local`, `.lan`, `.corp`…) ne lui sont jamais envoyées. Réglage propre à chaque appareil,
désactivé par défaut.

## Modifier l'appli

Pour l'essayer sur le PC sans la mettre en ligne :

```bash
python3 -m http.server 8765
```

puis ouvrir http://localhost:8765 (les données y sont séparées de celles de la version en ligne).

Après une modification publiée, l'appli se met à jour en arrière-plan, au chargement et au retour
sur l'appli : une notification « Nouvelle version de Favoris prête — Recharger » s'affiche, et le
menu ⋮ propose de recharger. Le numéro de version est en bas du menu ⋮, avec la date de mise en
ligne de cette version (celle que GitHub Pages donne aux fichiers publiés). À chaque publication,
augmenter `VERSION` dans `sw.js` et `APP_VERSION` dans `app.js` (`npm test` vérifie qu'ils sont
égaux).
