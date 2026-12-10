@PluginMethod
    public void pickCoverFromGoogleImages(PluginCall call) {
        final JSObject data = call.getData();
        final long bookId = data.optLong("id", 0L);
        final String title = call.getString("title", "");
        final String author = call.getString("author", "");
        final int maxWidth = call.getInt("maxWidth", 560);

        if (title == null || title.trim().isEmpty()) {
            call.reject("Informe o título do livro para pesquisar no Google Imagens.");
            return;
        }

        initExecutors();
        GoogleImagesCoverPickerDialog.show(
            getActivity(),
            heavyExecutor,
            bookId,
            title.trim(),
            author != null ? author.trim() : "",
            maxWidth,
            new GoogleImagesCoverPickerDialog.Callback() {
                @Override
                public void onCoverSaved(String coverPath) {
                    runDb(call, () -> {
                        if (bookId > 0 && coverPath != null && !coverPath.isEmpty()) {
                            saveBookCoverPathInDb(bookId, coverPath);
                        }
                        JSObject out = new JSObject();
                        out.put("ok", true);
                        out.put("cancelled", false);
                        out.put("id", bookId);
                        out.put("coverPath", coverPath != null ? coverPath : "");
                        call.resolve(out);
                    });
                }

                @Override
                public void onCancelled() {
                    JSObject out = new JSObject();
                    out.put("ok", false);
                    out.put("cancelled", true);
                    call.resolve(out);
                }

                @Override
                public void onError(String message) {
                    call.reject(message != null ? message : "Erro ao abrir Google Imagens.");
                }
            }
        );
    }
