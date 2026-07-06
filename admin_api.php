<?php
// ============================================================
// admin_api.php — бэкенд для админки ООО СОЛЬ
// Размести рядом с admin.html на сервере
// ============================================================

// ── КОНФИГ ──────────────────────────────────────────────────

// Хэш пароля. Сгенерируй свой:
//   php -r "echo password_hash('ВАШ_ПАРОЛЬ', PASSWORD_BCRYPT);"
// Никогда не храни сам пароль — только хэш.
// !! ВАЖНО: хэш ВСЕГДА в одинарных кавычках — иначе PHP сломает $2y$12$...
// Чтобы сгенерировать хэш: открой в браузере
//   https://7salt.ru/admin_api.php?generate&pwd=ВАШ_ПАРОЛЬ
// Скопируй результат и вставь ниже в одинарных кавычках.
define('ADMIN_PASSWORD_HASH', '$2y$12$REPLACE_WITH_YOUR_OWN_BCRYPT_HASH');

// Папка для загрузки фото (относительно корня сайта)
define('UPLOAD_DIR', __DIR__ . '/img/products/');
define('UPLOAD_URL', '/img/products/');

// Максимальный размер файла (5 МБ)
define('MAX_FILE_SIZE', 5 * 1024 * 1024);

// Allowed MIME types
define('ALLOWED_TYPES', ['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

// Session lifetime (8 часов)
define('SESSION_LIFETIME', 8 * 60 * 60);

// ────────────────────────────────────────────────────────────

// ── Генератор хэша ──────────────────────────────────────────
// Использование: /admin_api.php?generate&pwd=ВАШ_ПАРОЛЬ
// УДАЛИ этот блок после того как вставишь хэш в ADMIN_PASSWORD_HASH
if (isset($_GET['generate'])) {
    header('Content-Type: text/plain; charset=utf-8');
    $pwd = $_GET['pwd'] ?? '';
    if (!$pwd) {
        echo "Укажи пароль: ?generate&pwd=ВАШ_ПАРОЛЬ";
        exit;
    }
    $hash = password_hash($pwd, PASSWORD_BCRYPT, ['cost' => 12]);
    echo "Твой хэш (скопируй целиком в одинарных кавычках):

";
    echo $hash . "

";
    echo "Проверка: " . (password_verify($pwd, $hash) ? "✅ OK" : "❌ FAIL");
    exit;
}

// ── Отладка хэша ─────────────────────────────────────────────
// Если логин не работает — открой /admin_api.php?debug
// УДАЛИ после решения проблемы
if (isset($_GET['debug'])) {
    header('Content-Type: text/plain; charset=utf-8');
    $stored = ADMIN_PASSWORD_HASH;
    echo "Длина хэша: " . strlen($stored) . " (должна быть 60)
";
    echo "Первые 7 символов: " . substr($stored, 0, 7) . " (должно быть \$2y\$12\$)
";
    echo "Хэш начинается с \$2y: " . (strpos($stored, '$2y') === 0 ? "✅ ДА" : "❌ НЕТ — хэш повреждён") . "
";
    exit;
}
// ────────────────────────────────────────────────────────────

// cookie_samesite через ini_set для совместимости с PHP < 7.3
ini_set('session.cookie_httponly', 1);
ini_set('session.use_strict_mode', 1);
ini_set('session.cookie_lifetime', SESSION_LIFETIME);
// SameSite вручную через заголовок (работает на всех версиях PHP)
header('Set-Cookie: ' . session_name() . '=' . session_id() . '; Path=/; HttpOnly; SameSite=Strict');

session_start();

header('Content-Type: application/json; charset=utf-8');

// CORS — разрешаем только с того же домена
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$host   = $_SERVER['HTTP_HOST'] ?? '';
if ($origin && parse_url($origin, PHP_URL_HOST) === $host) {
    header("Access-Control-Allow-Origin: $origin");
    header('Access-Control-Allow-Credentials: true');
}
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    jsonError('Method not allowed', 405);
}

$body   = file_get_contents('php://input');
$data   = json_decode($body, true);
$action = $data['action'] ?? '';

// ── Роутер ──────────────────────────────────────────────────
switch ($action) {
    case 'login':       handleLogin($data);  break;
    case 'logout':      handleLogout();      break;
    case 'check':       handleCheck();       break;
    case 'upload':      requireAuth(); handleUpload($data); break;
    default:            jsonError('Unknown action'); break;
}

// ============================================================
// ЛОГИН
// ============================================================
function handleLogin(array $data): void {
    $password = $data['password'] ?? '';

    // Защита от брутфорса: проверяем не больше 5 попыток в минуту
    $attempts_key = 'login_attempts';
    $attempts     = $_SESSION[$attempts_key] ?? 0;
    $last_attempt = $_SESSION['last_attempt'] ?? 0;

    if ($attempts >= 5 && (time() - $last_attempt) < 60) {
        jsonError('Слишком много попыток. Подождите 1 минуту.', 429);
    }

    if (time() - $last_attempt > 60) {
        // Сбрасываем счётчик после минуты тишины
        $_SESSION[$attempts_key] = 0;
    }

    if (!password_verify($password, ADMIN_PASSWORD_HASH)) {
        $_SESSION[$attempts_key] = ($attempts + 1);
        $_SESSION['last_attempt'] = time();
        // Задержка чтобы усложнить брутфорс (всегда одинаковое время ответа)
        sleep(1);
        jsonError('Неверный пароль', 401);
    }

    // Успешный логин
    session_regenerate_id(true); // защита от session fixation
    $_SESSION['authenticated'] = true;
    $_SESSION['auth_time']     = time();
    $_SESSION[$attempts_key]   = 0;

    jsonOk(['message' => 'OK']);
}

// ============================================================
// ЛОГАУТ
// ============================================================
function handleLogout(): void {
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $p = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000,
            $p['path'], $p['domain'], $p['secure'], $p['httponly']);
    }
    session_destroy();
    jsonOk(['message' => 'Logged out']);
}

// ============================================================
// ПРОВЕРКА СЕССИИ
// ============================================================
function handleCheck(): void {
    if (!isAuthenticated()) {
        jsonError('Not authenticated', 401);
    }
    // Сессия истекает через SESSION_LIFETIME секунд от auth_time
    $expires = ($_SESSION['auth_time'] ?? 0) + SESSION_LIFETIME;
    jsonOk(['expires_in' => $expires - time()]);
}

// ============================================================
// ЗАГРУЗКА ФАЙЛА
// ============================================================
function handleUpload(array $data): void {
    $base64 = $data['base64'] ?? '';
    $name   = $data['filename'] ?? '';

    if (!$base64 || !$name) {
        jsonError('base64 и filename обязательны');
    }

    // Парсим data URL: data:image/jpeg;base64,xxxxx
    if (!preg_match('/^data:([^;]+);base64,(.+)$/s', $base64, $m)) {
        jsonError('Неверный формат base64');
    }
    $mimeType = $m[1];
    $rawData  = base64_decode($m[2], true);

    if ($rawData === false) {
        jsonError('Ошибка декодирования base64');
    }

    // Проверяем MIME
    if (!in_array($mimeType, ALLOWED_TYPES, true)) {
        jsonError('Недопустимый тип файла. Разрешены: JPG, PNG, WEBP, GIF');
    }

    // Проверяем реальный MIME через finfo (защита от подмены)
    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $realMime = $finfo->buffer($rawData);
    if (!in_array($realMime, ALLOWED_TYPES, true)) {
        jsonError('Файл не является изображением');
    }

    // Размер
    if (strlen($rawData) > MAX_FILE_SIZE) {
        jsonError('Файл слишком большой (максимум 5 МБ)');
    }

    // Безопасное имя файла: только буквы, цифры, дефис, точка
    $safeName = preg_replace('/[^a-zA-Z0-9_\-\.]/', '_', basename($name));
    // Убеждаемся что расширение соответствует MIME
    $ext = extensionForMime($mimeType);
    $safeName = pathinfo($safeName, PATHINFO_FILENAME) . '.' . $ext;

    // Создаём папку если нет
    if (!is_dir(UPLOAD_DIR)) {
        if (!mkdir(UPLOAD_DIR, 0755, true)) {
            jsonError('Не удалось создать папку ' . UPLOAD_DIR);
        }
    }

    $targetPath = UPLOAD_DIR . $safeName;

    if (file_put_contents($targetPath, $rawData) === false) {
        jsonError('Ошибка записи файла');
    }

    // Права на файл
    chmod($targetPath, 0644);

    jsonOk([
        'path' => UPLOAD_URL . $safeName,
        'filename' => $safeName,
    ]);
}

// ============================================================
// ХЕЛПЕРЫ
// ============================================================
function isAuthenticated(): bool {
    if (empty($_SESSION['authenticated'])) return false;
    // Проверяем не истекла ли сессия
    if ((time() - ($_SESSION['auth_time'] ?? 0)) > SESSION_LIFETIME) {
        session_destroy();
        return false;
    }
    return true;
}

function requireAuth(): void {
    if (!isAuthenticated()) {
        jsonError('Требуется авторизация', 401);
    }
}

function extensionForMime(string $mime): string {
    return [
        'image/jpeg' => 'jpg',
        'image/png'  => 'png',
        'image/webp' => 'webp',
        'image/gif'  => 'gif',
    ][$mime] ?? 'jpg';
}

function jsonOk(array $data): void {
    echo json_encode(array_merge(['ok' => true], $data), JSON_UNESCAPED_UNICODE);
    exit;
}

function jsonError(string $msg, int $code = 400): void {
    http_response_code($code);
    echo json_encode(['ok' => false, 'error' => $msg], JSON_UNESCAPED_UNICODE);
    exit;
}