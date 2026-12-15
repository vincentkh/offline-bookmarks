# Favoris

Une page de favoris en cartes, façon start.me, qui marche hors ligne sur PC et sur téléphone.
Aucune dépendance, aucun serveur à faire tourner : de simples fichiers statiques.

- Des **pages** (Perso, Pro…) découpées en **colonnes** de **cartes**, chaque carte contient des liens.
- **Glisser-déposer** des liens d'une carte à l'autre, et des cartes d'une colonne à l'autre.
  Sur téléphone : appui long, puis glisser. Lâcher un élément sur l'onglet d'une page l'y envoie
  (ou le survoler un instant pour ouvrir la page et le placer précisément).
- **Réglages par carte** : taille des icônes, taille du texte, affichage en liste ou en grille.
- **Partager → Favoris** sur Android pour ajouter un lien depuis n'importe quelle appli.
- **Fond d'écran** : une couleur ou une image, comme sur start.me.
- Recherche dans tous les liens, thème clair / sombre, export et import en fichier.

## Fichiers

| Fichier                 | Rôle                                                                  |
| ----------------------- | --------------------------------------------------------------------- |
| `index.html`            | la page                                                               |
| `app.js`                | toute la logique (affichage, glisser-déposer, import, export)        |
| `styles.css`            | l'apparence, téléphone compris                                        |
| `sw.js`                 | le service worker : garde l'appli et les icônes pour le hors ligne    |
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
(6 au plus). start.me liste les widgets colonne par colonne sans dire où chaque colonne s'arrête :
l'import coupe la liste là où les colonnes ont les hauteurs les plus proches, ce qui retrouve en
général la disposition d'origine ; sinon, il suffit de glisser les cartes. Les pages d'exemple
Perso et Pro, si elles n'ont jamais été modifiées, peuvent être retirées au passage (case cochée
par défaut). Les widgets de notes et de tâches ne font pas partie de l'export start.me.
Un export de favoris de navigateur (Chrome, Firefox) s'importe de la même façon.

## Utilisation

- **Ouvrir un lien** : un clic (il s'ouvre dans un nouvel onglet).
- **Mode édition** : le crayon en haut (ou la touche `E`). Toucher un lien ouvre sa fiche
  (adresse, titre, carte, icône personnalisée, suppression) ; toucher le titre d'une carte ouvre
  ses réglages. Des boutons « Ajouter un lien » et « Nouvelle carte » apparaissent.
- **Réglages d'une carte** : bouton ⋯ de la carte → **Titre, taille et affichage…**. Les curseurs
  s'appliquent en direct ; « Appliquer ces réglages à toute la page » les recopie sur les autres cartes.
- **Pages** : le `+` à côté des onglets en crée une (ou menu ⋮ → **Nouvelle page**) ;
  menu ⋮ → **Supprimer la page « … »** supprime la page affichée (« Annuler » pour revenir en
  arrière) ; double-clic sur un onglet (ou menu ⋮ → **Page : nom et colonnes…**) pour la renommer,
  changer son nombre de colonnes ou la déplacer.
- **Fond d'écran** : menu ⋮ → **Fond d'écran…** : aucun, une couleur, ou une image (choisie sur
  l'appareil, ou par son adresse web). Le réglage est propre à chaque appareil et ne fait pas partie
  des sauvegardes ; l'image reste disponible hors ligne.
- **Ajout rapide sur PC** : glisser une adresse depuis la barre du navigateur, ou un lien d'une
  page web, directement sur une carte.
- **Ajout rapide sur Android** : une fois l'appli installée, **Partager → Favoris** depuis Chrome
  ou une autre appli ouvre la fiche « Ajouter un lien » déjà remplie ; il reste à choisir la carte
  (la dernière utilisée est proposée). Un lien déjà enregistré est signalé. Marche aussi hors ligne.
  Si l'appli était installée avant cette fonction, Favoris peut mettre jusqu'à un jour à apparaître
  dans le menu Partager ; la désinstaller puis la réinstaller la fait apparaître tout de suite.
  Pas d'équivalent sur iPhone, Safari ne le permet pas aux applis web.
- **Recherche** : la touche `/`, puis `↑` `↓` et `Entrée` pour ouvrir le lien choisi.
- **Annuler** : après une suppression ou un import, le bouton « Annuler » de la notification.

## Sauvegarde et passage PC ↔ téléphone

Les favoris sont enregistrés **sur chaque appareil**, dans le stockage du navigateur, pour cette
adresse précise : le PC et le téléphone ont chacun leur copie, et `localhost` et `github.io` aussi.

- menu ⋮ → **Exporter une sauvegarde** crée un fichier `.json` complet (pages, colonnes, tailles).
- menu ⋮ → **Importer un fichier…** le relit : **Tout remplacer** (pour recopier un appareil sur
  l'autre) ou **Ajouter à mes pages**.
- **Exporter pour un navigateur** crée un fichier `.html` de favoris lisible par Chrome, Firefox ou start.me.

Effacer les données du site dans le navigateur efface aussi les favoris : gardez un export récent.

## Icônes des sites

L'icône de chaque site est demandée directement au site (`/apple-touch-icon.png`, puis
`/favicon.ico`), sans service tiers qui verrait passer vos adresses. Une fois affichée, elle est
gardée pour le hors ligne. Si un site n'en fournit pas, une pastille avec son initiale la remplace ;
on peut aussi indiquer l'adresse d'une image dans la fiche du lien (« Icône personnalisée »).

## Modifier l'appli

Pour l'essayer sur le PC sans la mettre en ligne :

```bash
python3 -m http.server 8765
```

puis ouvrir http://localhost:8765 (les données y sont séparées de celles de la version en ligne).

Après une modification publiée, l'appli se met à jour en arrière-plan : la nouvelle version
s'affiche au lancement suivant. Si vous modifiez `sw.js`, augmentez aussi sa constante `VERSION`.
