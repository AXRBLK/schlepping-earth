# Bag photos to cut out

Drop one photo per bag model in this folder, then open `/cutouts/` on the site
(Chrome or Edge), choose this repo folder, and press **Cut out**.

**File name:** the brand and model, as listed on the `/cutouts/` page. Each bag there
has a "Copy name" button. Capitals, spaces and punctuation don't matter, and any
image type works:

    Patagonia Black Hole Duffel 55L.jpg
    porter-yoshida-co_tanker-daypack.png

Photos in this folder are not committed (see `.gitignore`). The page writes the
cutouts to `assets/bags/` and the list the site reads to `js/data/cutouts.js`;
commit and push those two.
