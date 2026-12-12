UPDATE uploads SET audience = (SELECT layer FROM users WHERE users.email = uploads.author) WHERE audience IS NULL
