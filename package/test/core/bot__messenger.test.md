# Messenger

## Receive only human text for the configured Page

```execute
echo '{"bot":{"pageId":"123"},"rawBody":"{\"object\":\"page\",\"entry\":[{\"id\":\"123\",\"messaging\":[{\"message\":{\"mid\":\"m1\",\"text\":\"Hi\"},\"sender\":{\"id\":\"456\"},\"recipient\":{\"id\":\"123\"}}]}]}"}' | aux4 bot messenger ingest-parse
```

```expect
[{"key":"m1","kind":"message","chatId":"456","userId":"456","text":"Hi","files":[]}]
```

## Refuse a missing signature

```execute
echo '{"method":"POST","headers":{},"bot":{"appSecret":"fixture"},"rawBody":"{}"}' | aux4 bot messenger verify
```

```expect
{"valid":false,"statusCode":401}
```
