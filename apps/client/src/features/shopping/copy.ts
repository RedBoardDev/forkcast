export const shoppingCopy = {
  pricePair: (a: string, b: string) => `Utilisé ${a} · En caisse ${b}`,
  deposit: (value: string) => `Consigne incluse de ${value} par lot`,
  unknownPack:
    "Impossible de vérifier le format et le prix de ce produit. Essayez un autre nom ou saisissez le prix.",
  noResults: "Aucun produit trouvé. Essayez un autre nom ou saisissez le prix.",
  perPerson: (price: string) => `${price} / pers.`,
  checkout: (price: string) => `${price} en caisse`,
  priced: (n: number, total: number) =>
    n === 0 ? `Prix connus · 0/${total}` : `Total partiel · ${n}/${total} prix connus`,
  left: (value: string) => `Reste ${value}`,
  conversion: "Conversion à préciser",
  missingQuantity: "Précisez la quantité utilisée pour calculer le coût de cet ingrédient.",
  invalidPrice: "Vérifiez le prix et la quantité par paquet.",
  stored: "Produit mémorisé",
  unavailable: "S-kaupat est inaccessible. Réessayez ou saisissez le prix du magasin.",
  checkProduct:
    "Prix publics du magasin indiqué. Vérifiez le produit et le format avant de valider.",
  partial: "Certains formats ou prix n’ont pas pu être vérifiés.",
  linkFailed: "Impossible d’ouvrir le lien.",
  personal: "Cette conversion personnelle rendra le coût approximatif.",
  sorted: "Triés selon le montant à payer pour cette quantité, consignes comprises.",
  localEstimate:
    "Cette estimation reste sur cet appareil, pour cette ligne et ce nombre de portions. La recette d’origine est conservée.",
  invalidUnit: "Précisez la quantité en grammes, millilitres ou pièces pour ce calcul.",
  cash: "En caisse",
  hint: "Touchez un ingrédient pour choisir un produit S-kaupat ou saisir son prix.",
  approximate: "≈ Prix ou quantité estimés",
  extraHint:
    "Vous pouvez aussi noter un article sans quantité. Précisez-la plus tard pour estimer le coût.",
  optional: "Inclure les ingrédients facultatifs",
  catalogError:
    "Catalogue indisponible. Certaines conversions et associations de produits sont désactivées.",
  none: "Aucun ingrédient sélectionné.",
  sources: "Recettes et ajouts",
  local:
    "Liste et prix enregistrés sur cet appareil. Pour actualiser une recette modifiée, ajoutez-la à nouveau.",
};
