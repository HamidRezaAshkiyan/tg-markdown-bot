#Requires -Version 7.0
[CmdletBinding()]
param(
    [Parameter()]
    [string]$BotToken = $env:BOT_TOKEN,

    [Parameter()]
    [string]$WorkerUrl = $env:WORKER_URL,

    [Parameter()]
    [string]$WebhookSecret = $env:WEBHOOK_SECRET,

    [Parameter()]
    [switch]$Delete
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($BotToken)) {
    throw "BOT_TOKEN is required (pass -BotToken or set `$env:BOT_TOKEN)."
}

if ($Delete) {
    Write-Host "Deleting Telegram webhook..."
    $response = Invoke-RestMethod -Method Post `
        -Uri "https://api.telegram.org/bot$BotToken/deleteWebhook" `
        -ContentType "application/json" `
        -Body (@{ drop_pending_updates = $true } | ConvertTo-Json)
    $response | ConvertTo-Json -Depth 5
    return
}

if ([string]::IsNullOrWhiteSpace($WorkerUrl)) {
    throw "WORKER_URL is required (pass -WorkerUrl or set `$env:WORKER_URL)."
}

$body = @{
    url             = $WorkerUrl
    allowed_updates = @("message", "channel_post", "callback_query", "inline_query")
}

if (-not [string]::IsNullOrWhiteSpace($WebhookSecret)) {
    $body.secret_token = $WebhookSecret
}

Write-Host "Setting Telegram webhook to $WorkerUrl..."
$response = Invoke-RestMethod -Method Post `
    -Uri "https://api.telegram.org/bot$BotToken/setWebhook" `
    -ContentType "application/json" `
    -Body ($body | ConvertTo-Json)
$response | ConvertTo-Json -Depth 5
