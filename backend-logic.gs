// ==========================================
// НАСТРОЙКИ
// ==========================================
const TELEGRAM_TOKEN   = 'YOUR_TELEGRAM_BOT_TOKEN';
const TELEGRAM_CHAT_ID = 'YOUR_TELEGRAM_CHAT_ID';
const PRODUCTS_SHEET   = 'Products';

// ==========================================
// 1. doGet — отдаём товары + ping
// ==========================================
function doGet(e) {
  if (e.parameter && e.parameter.type === 'ping') {
    return responseJSON({
      status: 'connected',
      message: 'Google Sheets Backend is Online 🟢',
      timestamp: new Date().toString()
    });
  }

  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PRODUCTS_SHEET);
  if (!sheet) return responseJSON([]);

  const data    = sheet.getDataRange().getValues();
  const headers = data[0];
  const products = [];

  const isAdmin = e.parameter && e.parameter.admin === '1';

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (row[0] === '') continue;
    const obj = {};
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = row[j];
    }
    obj.row = i + 1; // нужен для update/delete из админки

    // Если колонка active есть — скрываем неактивные товары на сайте
    // В админке показываем все (admin=1)
    const activeVal = obj['active'];
    if (!isAdmin && activeVal !== undefined && activeVal !== '' && String(activeVal) === '0') {
      continue;
    }

    products.push(obj);
  }

  return responseJSON(products);
}

// ==========================================
// 2. doPost — роутер
// ==========================================
function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    switch (data.type) {
      case 'feedback':      return handleFeedback(data);
      case 'addProduct':    return handleAddProduct(data);
      case 'updateProduct': return handleUpdateProduct(data);
      case 'deleteProduct': return handleDeleteProduct(data);
      case 'toggleActive':  return handleToggleActive(data);
      default:              return handleOrder(data);
    }
  } catch (error) {
    console.error('Ошибка doPost: ' + error.toString());
    return responseJSON({ status: 'error', message: error.toString() });
  }
}

// ==========================================
// 3. ЗАКАЗ (с отправкой в Telegram и на Почту)
// ==========================================

// Укажите email, на который будут приходить уведомления о заказах
const ADMIN_EMAIL = 'salt02@yandex.ru'; 

function handleOrder(data) {
  const sheet   = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Orders');
  const orderId = 'ORD-' + Math.floor(1000 + Math.random() * 9000);
  const date    = new Date();

  let itemsStr = Array.isArray(data.cart) ? data.cart.join(',\n') : String(data.cart);

  // 1. Запись в таблицу
  if (sheet) {
    sheet.appendRow([date, orderId, data.name, data.phone, itemsStr, data.total, 'New']);
  }

  // 2. Отправка в Telegram
  if (typeof TELEGRAM_TOKEN !== 'undefined' && typeof TELEGRAM_CHAT_ID !== 'undefined') {
    const msg = `🔔 <b>НОВЫЙ ЗАКАЗ ${orderId}</b>\n\n` +
                `👤 <b>${data.name}</b>\n` +
                `📞 <a href="tel:${data.phone}">${data.phone}</a>\n\n` +
                `📦 <b>Состав заказа:</b>\n${itemsStr}\n\n` +
                `💰 <b>Итого:</b> ${data.total}`;
    sendToTelegram(msg);
  }

  // 3. Отправка на Email
  try {
    const emailSubject = `Новый заказ ${orderId} | ООО СОЛЬ`;
    
    // Текстовая версия письма (fallback)
    const emailBody = `НОВЫЙ ЗАКАЗ ${orderId}\n\n` +
                      `Имя: ${data.name}\n` +
                      `Телефон: ${data.phone}\n\n` +
                      `Состав заказа:\n${itemsStr}\n\n` +
                      `Итого: ${data.total} руб.`;

    // HTML версия письма (красивая разметка)
    const emailHtmlBody = `
      <div style="font-family: Arial, sans-serif; color: #333; max-width: 600px;">
        <h2 style="color: #0c2d63;">🔔 Новый заказ ${orderId}</h2>
        <p><b>👤 Клиент:</b> ${data.name}</p>
        <p><b>📞 Телефон:</b> <a href="tel:${data.phone}">${data.phone}</a></p>
        <hr style="border: none; border-top: 1px solid #eee; margin: 15px 0;">
        <h3 style="color: #0c2d63; margin-bottom: 10px;">📦 Состав заказа:</h3>
        <pre style="background: #f8f9fa; padding: 15px; border-radius: 8px; font-family: inherit; font-size: 14px; white-space: pre-wrap;">${itemsStr}</pre>
        <hr style="border: none; border-top: 1px solid #eee; margin: 15px 0;">
        <h3 style="margin-top: 0;">💰 Итого: <span style="color: #0d6efd;">${data.total} ₽</span></h3>
      </div>
    `;

    MailApp.sendEmail({
      to: ADMIN_EMAIL,
      subject: emailSubject,
      body: emailBody,
      htmlBody: emailHtmlBody
    });
  } catch (error) {
    console.error('Ошибка отправки email: ' + error.toString());
  }

  return responseJSON({ status: 'success', id: orderId });
}

// ==========================================
// 4. ОБРАТНАЯ СВЯЗЬ (без изменений)
// ==========================================
function handleFeedback(data) {
  if (TELEGRAM_TOKEN && TELEGRAM_CHAT_ID) {
    const msg = `📩 <b>НОВОЕ СООБЩЕНИЕ</b>\n\n` +
                `👤 Имя: ${data.name}\n` +
                `📞 Телефон: ${data.phone}\n` +
                `✉️ Email: ${data.email}\n` +
                `📝 Текст: ${data.message}`;
    sendToTelegram(msg);
  }
  return responseJSON({ status: 'success' });
}

// ==========================================
// 5. CRUD ТОВАРОВ — только для админки
// ==========================================

function handleAddProduct(data) {
  const sheet   = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PRODUCTS_SHEET);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];

  const lastRow = sheet.getLastRow();
  let newId = 1;
  if (lastRow > 1) {
    const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues().flat();
    newId = Math.max(...ids.map(Number).filter(n => !isNaN(n) && n > 0), 0) + 1;
  }

  const obj = {
    id: newId,
    category:    data.category    || '',
    title:       data.title       || '',
    price:       data.price       || 0,
    weight:      data.weight      || '',
    variant:     data.variant     || '',
    image:       data.image       || '',
    description: data.description || '',
  };

  // Строим строку в порядке заголовков таблицы
  const row = headers.map(h => {
    const key = String(h).toLowerCase();
    return obj[key] !== undefined ? obj[key] : '';
  });
  sheet.appendRow(row);

  if (TELEGRAM_TOKEN && TELEGRAM_CHAT_ID) {
    sendToTelegram(`➕ <b>Добавлен товар</b>\n${data.category} / ${data.title}\n${data.weight} — ${data.price} ₽`);
  }

  return responseJSON({ status: 'success', id: newId });
}

function handleUpdateProduct(data) {
  const sheet   = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PRODUCTS_SHEET);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const rowNum  = parseInt(data.row);

  if (!rowNum || rowNum < 2) {
    return responseJSON({ status: 'error', message: 'Неверный номер строки: ' + data.row });
  }

  const updates = {
    category:    data.category    || '',
    title:       data.title       || '',
    price:       data.price       || 0,
    weight:      data.weight      || '',
    variant:     data.variant     || '',
    image:       data.image       || '',
    description: data.description || '',
  };

  headers.forEach(function(h, idx) {
    const key = String(h).toLowerCase();
    if (updates[key] !== undefined) {
      sheet.getRange(rowNum, idx + 1).setValue(updates[key]);
    }
  });

  return responseJSON({ status: 'success' });
}

function handleDeleteProduct(data) {
  const sheet  = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PRODUCTS_SHEET);
  const rowNum = parseInt(data.row);

  if (!rowNum || rowNum < 2) {
    return responseJSON({ status: 'error', message: 'Неверный номер строки: ' + data.row });
  }

  const title = sheet.getRange(rowNum, 3).getValue();
  sheet.deleteRow(rowNum);

  if (TELEGRAM_TOKEN && TELEGRAM_CHAT_ID) {
    sendToTelegram('🗑 <b>Удалён товар</b>\n' + title);
  }

  return responseJSON({ status: 'success' });
}

function handleToggleActive(data) {
  const sheet   = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PRODUCTS_SHEET);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const rowNum  = parseInt(data.row);

  if (!rowNum || rowNum < 2) {
    return responseJSON({ status: 'error', message: 'Неверный номер строки: ' + data.row });
  }

  // Ищем колонку active
  const activeColIdx = headers.findIndex(h => String(h).toLowerCase() === 'active');
  if (activeColIdx === -1) {
    return responseJSON({ status: 'error', message: 'Колонка active не найдена в таблице' });
  }

  const newValue = data.active ? 1 : 0;
  sheet.getRange(rowNum, activeColIdx + 1).setValue(newValue);

  return responseJSON({ status: 'success', active: newValue });
}

// ==========================================
// 6. ВСПОМОГАТЕЛЬНЫЕ (без изменений)
// ==========================================
function sendToTelegram(text) {
  try {
    const url = 'https://api.telegram.org/bot' + TELEGRAM_TOKEN + '/sendMessage';
    UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({
        chat_id: TELEGRAM_CHAT_ID,
        text: text,
        parse_mode: 'HTML',
        disable_web_page_preview: true
      })
    });
  } catch (e) {
    console.error('Ошибка отправки в Telegram: ' + e.toString());
  }
}

function responseJSON(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ==========================================
// 7. ПЕРВИЧНАЯ НАСТРОЙКА (без изменений)
// ==========================================
function initialSetup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  let productSheet = ss.getSheetByName('Products');
  if (!productSheet) {
    productSheet = ss.insertSheet('Products');
    productSheet.appendRow(['id', 'category', 'title', 'price', 'weight', 'variant', 'image', 'description', 'active']);
  }

  let orderSheet = ss.getSheetByName('Orders');
  if (!orderSheet) {
    orderSheet = ss.insertSheet('Orders');
    orderSheet.appendRow(['Date', 'Order ID', 'Client Name', 'Phone', 'Items', 'Total Sum', 'Status']);
  }
}

// ==========================================
// 8. МЕНЮ + ПРАЙС-ЛИСТ (без изменений)
// ==========================================
function onOpen() {
  SpreadsheetApp.getUi().createMenu('⚡ АДМИНКА')
    .addItem('📄 Обновить ПРАЙС-ЛИСТ', 'generatePriceList')
    .addToUi();
}

function generatePriceList() {
  const ss          = SpreadsheetApp.getActiveSpreadsheet();
  const sourceSheet = ss.getSheetByName('Products');
  const data        = sourceSheet.getDataRange().getValues();

  let targetSheet = ss.getSheetByName('PriceList');
  if (!targetSheet) targetSheet = ss.insertSheet('PriceList');
  else targetSheet.clear();

  targetSheet.setHiddenGridlines(true);
  targetSheet.getRange('A1:D1').merge()
    .setValue('ПРАЙС-ЛИСТ ООО «СОЛЬ»')
    .setFontSize(16).setFontWeight('bold')
    .setBackground('#0c2d63').setFontColor('#ffffff')
    .setHorizontalAlignment('center');

  const printData = [['КАТЕГОРИЯ', 'НАИМЕНОВАНИЕ', 'ФАСОВКА', 'ЦЕНА (с НДС)']];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (row[0] === '') continue;
    printData.push([row[1], row[2], row[4], row[3]]);
  }

  if (printData.length > 0) {
    targetSheet.getRange(5, 1, printData.length, 4)
      .setValues(printData)
      .setBorder(true, true, true, true, true, true, '#000000', SpreadsheetApp.BorderStyle.SOLID);
    targetSheet.autoResizeColumns(1, 4);
  }
}