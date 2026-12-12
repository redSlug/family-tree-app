UPDATE comments SET audience = (SELECT layer FROM users WHERE users.email = comments.author) WHERE audience IS NULL
