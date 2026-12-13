// Server messages in each person's language. English text with {holes} is the key. Anything without a translation stays in English.
// Written by Claude, not a native speaker: have native speakers read them.
const T = [
  ['Enter the customer name.', 'Escribe el nombre del cliente.', 'Saisissez le nom du client.', 'نام مشتری را وارد کنید.'],
  ['Enter the customer phone number.', 'Escribe el teléfono del cliente.', 'Saisissez le téléphone du client.', 'شمارهٔ تلفن مشتری را وارد کنید.'],
  ['That phone number does not look right.', 'Ese número de teléfono no parece correcto.', "Ce numéro de téléphone n'a pas l'air correct.", 'این شمارهٔ تلفن درست به نظر نمی‌رسد.'],
  ['Choose the pickup date and time.', 'Elige la fecha y la hora de recogida.', "Choisissez la date et l'heure de retrait.", 'تاریخ و ساعت تحویل را انتخاب کنید.'],
  ['The bakery is closed that day.', 'La panadería está cerrada ese día.', 'La boulangerie est fermée ce jour-là.', 'نانوایی آن روز تعطیل است.'],
  ['Pickups that day are between {a} and {b}.', 'Ese día se puede recoger entre {a} y {b}.', 'Ce jour-là, les retraits se font entre {a} et {b}.', 'تحویل در آن روز بین {a} تا {b} است.'],
  ['The café kitchen closes at {a}. Choose an earlier pickup for kitchen food.', 'La cocina del café cierra a las {a}. Elige una hora de recogida más temprana para la comida de la cocina.', 'La cuisine du café ferme à {a}. Choisissez un retrait plus tôt pour les plats de la cuisine.', 'آشپزخانهٔ کافه ساعت {a} بسته می‌شود. برای غذای آشپزخانه ساعت زودتر انتخاب کنید.'],
  ['That pickup time has already passed.', 'Esa hora de recogida ya pasó.', "Cette heure de retrait est déjà passée.", 'آن ساعت تحویل گذشته است.'],
  ['Add at least one product.', 'Agrega al menos un producto.', 'Ajoutez au moins un produit.', 'حداقل یک محصول اضافه کنید.'],
  ['Choose a product from the list.', 'Elige un producto de la lista.', 'Choisissez un produit dans la liste.', 'یک محصول از فهرست انتخاب کنید.'],
  ['{p}: enter a quantity from 1 to 999.', '{p}: escribe una cantidad de 1 a 999.', '{p} : saisissez une quantité de 1 à 999.', '{p}: تعداد را از ۱ تا ۹۹۹ وارد کنید.'],
  ['{p}: type the price that was quoted.', '{p}: escribe el precio que se cotizó.', '{p} : saisissez le prix annoncé.', '{p}: قیمت اعلام‌شده را بنویسید.'],
  ['Choose unpaid, partially paid or paid.', 'Elige sin pagar, pago parcial o pagado.', 'Choisissez non payé, partiellement payé ou payé.', 'پرداخت‌نشده، ناقص یا کامل را انتخاب کنید.'],
  ['Paid in full means {m}.', 'Pagado completo significa {m}.', 'Payé en totalité signifie {m}.', 'پرداخت کامل یعنی {m}.'],
  ['Enter the amount paid so far (more than $0.00 and less than {m}).', 'Escribe lo que se ha pagado hasta ahora (más de $0.00 y menos de {m}).', "Saisissez le montant payé jusqu'ici (plus de 0,00 $ et moins de {m}).", 'مبلغ پرداخت‌شده تا اکنون را وارد کنید (بیشتر از $0.00 و کمتر از {m}).'],
  ['Please fix the highlighted fields.', 'Corrige los campos marcados.', 'Corrigez les champs en évidence.', 'لطفاً بخش‌های مشخص‌شده را اصلاح کنید.'],
  ['Please sign in.', 'Inicia sesión.', 'Veuillez vous connecter.', 'لطفاً وارد شوید.'],
  ['You do not have permission to do that.', 'No tienes permiso para hacer eso.', "Vous n'avez pas la permission de faire cela.", 'شما اجازهٔ این کار را ندارید.'],
  ['Wrong username or password.', 'Usuario o contraseña incorrectos.', 'Identifiant ou mot de passe incorrect.', 'نام کاربری یا رمز عبور اشتباه است.'],
  ['Too many wrong attempts. Try again in {s} seconds.', 'Demasiados intentos fallidos. Intenta de nuevo en {s} segundos.', 'Trop de tentatives échouées. Réessayez dans {s} secondes.', 'تلاش‌های اشتباه زیاد بود. {s} ثانیه دیگر دوباره امتحان کنید.'],
  ['Someone else changed this order while you were editing. Reload it and try again.', 'Alguien más cambió este pedido mientras lo editabas. Vuelve a cargarlo e inténtalo otra vez.', "Quelqu'un d'autre a modifié cette commande pendant votre modification. Rechargez-la et réessayez.", 'در حین ویرایش شما، شخص دیگری این سفارش را تغییر داد. دوباره بارگذاری کنید و تلاش کنید.'],
  ['This order was already picked up, so it cannot be changed.', 'Este pedido ya se entregó, no se puede cambiar.', 'Cette commande a déjà été remise, elle ne peut plus être modifiée.', 'این سفارش قبلاً تحویل داده شده و قابل تغییر نیست.'],
  ['This order is canceled, so it cannot be changed.', 'Este pedido está cancelado, no se puede cambiar.', 'Cette commande est annulée, elle ne peut pas être modifiée.', 'این سفارش لغو شده و قابل تغییر نیست.'],
  ['Acknowledge the change first.', 'Primero confirma el cambio.', "Confirmez d'abord la modification.", 'ابتدا تغییر را تأیید کنید.'],
  ['Already acknowledged.', 'Ya está confirmado.', 'Déjà confirmé.', 'قبلاً تأیید شده است.'],
  ['Say why the order is canceled.', 'Di por qué se cancela el pedido.', 'Dites pourquoi la commande est annulée.', 'بگویید چرا سفارش لغو می‌شود.'],
  ['The customer still owes {m}.', 'El cliente todavía debe {m}.', 'Le client doit encore {m}.', 'مشتری هنوز {m} بدهکار است.'],
  ['{d} has not acknowledged order #{n} (waiting {m} min)', '{d} no ha confirmado el pedido #{n} (esperando {m} min)', "{d} n'a pas confirmé la commande #{n} (en attente depuis {m} min)", '{d} سفارش شمارهٔ {n} را تأیید نکرده ({m} دقیقه منتظر)'],
  ['{d} has not acknowledged the change to order #{n} (waiting {m} min)', '{d} no ha confirmado el cambio del pedido #{n} (esperando {m} min)', "{d} n'a pas confirmé la modification de la commande #{n} (en attente depuis {m} min)", '{d} تغییر سفارش شمارهٔ {n} را تأیید نکرده ({m} دقیقه منتظر)'],
  ['{d}: part of order #{n} was removed. Please acknowledge.', '{d}: se quitó una parte del pedido #{n}. Por favor confirma.', "{d} : une partie de la commande #{n} a été retirée. Merci de confirmer.", '{d}: بخشی از سفارش شمارهٔ {n} حذف شد. لطفاً تأیید کنید.'],
  ['Order #{n} is due in {m} min. Still waiting on {list}', 'El pedido #{n} es para dentro de {m} min. Falta: {list}', 'La commande #{n} est prévue dans {m} min. En attente de : {list}', 'سفارش شمارهٔ {n} تا {m} دقیقه دیگر موعد دارد. منتظر: {list}'],
  ['Order #{n} was due at {t} and is not ready ({list})', 'El pedido #{n} era para las {t} y no está listo ({list})', "La commande #{n} était prévue à {t} et n'est pas prête ({list})", 'سفارش شمارهٔ {n} برای ساعت {t} بود و آماده نیست ({list})'],
  ['Order #{n} is unpaid ({m} due at pickup)', 'El pedido #{n} no está pagado ({m} al recoger)', "La commande #{n} n'est pas payée ({m} à régler au retrait)", 'سفارش شمارهٔ {n} پرداخت نشده ({m} هنگام تحویل)'],
  ['Order #{n} has no phone number', 'El pedido #{n} no tiene teléfono', "La commande #{n} n'a pas de numéro de téléphone", 'سفارش شمارهٔ {n} شمارهٔ تلفن ندارد'],
  ['Order #{n}: deposit of {m} has not been paid', 'Pedido #{n}: no se ha pagado el depósito de {m}', "Commande #{n} : l'acompte de {m} n'a pas été payé", 'سفارش شمارهٔ {n}: بیعانهٔ {m} پرداخت نشده است'],
  ['Closing recorded. Thank you.', 'Cierre registrado. Gracias.', 'Fermeture enregistrée. Merci.', 'بستن ثبت شد. ممنون.'],
];
const compiled = T.map(([en, ...rest]) => {
  const names = [];
  const pattern = '^' + en.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w+)\}/g, (_, n) => { names.push(n); return '(.+?)'; }) + '$';
  return { re: new RegExp(pattern), names, text: { es: rest[0], fr: rest[1], fa: rest[2] } };
});

export function translate(lang, message) {
  if (!lang || lang === 'en' || typeof message !== 'string') return message;
  for (const entry of compiled) {
    const m = entry.re.exec(message);
    if (!m) continue;
    const out = entry.text[lang];
    if (!out) return message;
    return out.replace(/\{(\w+)\}/g, (_, n) => { const i = entry.names.indexOf(n); return i >= 0 ? m[i + 1] : ''; });
  }
  return message;
}

export function translateAll(lang, value) {
  if (!lang || lang === 'en') return value;
  if (typeof value === 'string') return translate(lang, value);
  if (Array.isArray(value)) return value.map((v) => translateAll(lang, v));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, translateAll(lang, v)]));
  return value;
}

export const pickLang = (req) => ['es', 'fr', 'fa'].includes(req.headers['x-lang']) ? req.headers['x-lang'] : 'en';
