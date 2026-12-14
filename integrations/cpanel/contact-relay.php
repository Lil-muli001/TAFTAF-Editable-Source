<?php
declare(strict_types=1);

use PHPMailer\PHPMailer\PHPMailer;

function respond(int $status, bool $accepted = false): void
{
    http_response_code($status);
    header('Content-Type: application/json');
    header('Cache-Control: no-store');
    echo json_encode(['accepted' => $accepted]);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    respond(405);
}

$privateDirectory = dirname(__DIR__) . '/taftaf-mail';
$configFile = $privateDirectory . '/contact-config.php';
if (!is_file($configFile)) {
    respond(503);
}

$config = require $configFile;
$key = $_SERVER['HTTP_X_TAFTAF_RELAY_KEY'] ?? '';
$keyHash = $config['relay_key_sha256'] ?? '';
if (!preg_match('/\A[a-f0-9]{64}\z/', $keyHash) || !preg_match('/\A[a-f0-9]{64}\z/', $key) ||
    !hash_equals($keyHash, hash('sha256', $key))) {
    respond(403);
}

$body = file_get_contents('php://input', false, null, 0, 16001);
if ($body === false || strlen($body) > 16000) {
    respond(413);
}
$input = json_decode($body, true);
if (!is_array($input)) {
    respond(400);
}
foreach (['id', 'name', 'email', 'subject', 'message'] as $field) {
    if (!isset($input[$field]) || !is_string($input[$field]) || trim($input[$field]) === '') {
        respond(400);
    }
}
if (!preg_match('/\A[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\z/', $input['id']) ||
    !filter_var($input['email'], FILTER_VALIDATE_EMAIL) || strlen($input['subject']) > 480 ||
    strlen($input['name']) > 400 || strlen($input['message']) > 12000) {
    respond(400);
}

$autoload = $privateDirectory . '/vendor/autoload.php';
$port = (int) ($config['smtp_port'] ?? 0);
if (!is_file($autoload) || !in_array($port, [465, 587], true) ||
    !filter_var($config['smtp_username'] ?? '', FILTER_VALIDATE_EMAIL) ||
    empty($config['smtp_host']) || empty($config['smtp_password'])) {
    respond(503);
}
require $autoload;

try {
    $mail = new PHPMailer(true);
    $mail->isSMTP();
    $mail->Host = $config['smtp_host'];
    $mail->Port = $port;
    $mail->SMTPSecure = $port === 465 ? PHPMailer::ENCRYPTION_SMTPS : PHPMailer::ENCRYPTION_STARTTLS;
    $mail->SMTPAuth = true;
    $mail->Username = $config['smtp_username'];
    $mail->Password = $config['smtp_password'];
    $mail->Timeout = 5;
    $mail->CharSet = 'UTF-8';
    $mail->setFrom($mail->Username, 'TAFTAF Website');
    $mail->addAddress('info@taftaf.co.ke');
    $mail->addReplyTo($input['email']);
    $mail->MessageID = '<taftaf-contact-' . $input['id'] . '@taftaf.co.ke>';
    $mail->Subject = 'TAFTAF website: ' . preg_replace('/\s+/', ' ', $input['subject']);
    $mail->Body = "From: {$input['name']} <{$input['email']}>\n\n{$input['message']}";
    $mail->send();
} catch (Throwable $error) {
    error_log('TAFTAF contact relay SMTP delivery failed.');
    respond(502);
}
respond(200, true);
