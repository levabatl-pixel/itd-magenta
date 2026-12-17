# итд magenta — Android

Порт исходного PyQt6-приложения на Android WebView.

## Сборка APK
1. Установи Android Studio и JDK 17.
2. Открой эту папку в Android Studio (**File → Open**).
3. Дождись Gradle Sync; установи Android SDK 35, если IDE попросит.
4. Для проверки нажми **Run** и выбери телефон или эмулятор (Android 6.0+).
5. APK: **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
6. Файл появится в `app/build/outputs/apk/debug/app-debug.apk`.
7. Для публикации: **Build → Generate Signed Bundle / APK → APK**, создай keystore и сохрани его.

## Перенос
- Qt WebChannel и Python заменены прямыми Firebase Realtime Database REST-запросами в JS.
- WebView сохраняет cookies, localStorage и IndexedDB; выбор фоновой картинки использует системный Android picker.
- Инъекция выполняется на старте документа через AndroidX WebKit, если версия WebView поддерживает эту возможность.

## Важно
- Сохранены Firebase URL и пути из оригинального скрипта. Запись зависит от правил доступа Firebase; при закрытой базе потребуется добавить авторизацию.
- Селекторы DOM сайта взяты из оригинала и могут сломаться после изменения сайта.
- На старых WebView используется резервная инъекция после загрузки страницы.

## Сборка без Android Studio (GitHub Actions)

1. Создай репозиторий на https://github.com и загрузи в него всё содержимое этой папки.
2. Открой репозиторий на GitHub → вкладка **Actions**.
3. Выбери workflow **Build Android APK** → **Run workflow** → **Run workflow**.
4. Дождись завершения сборки (зелёная галочка).
5. Открой завершённый запуск workflow, найди раздел **Artifacts** и скачай `itd-magenta-debug-apk`.
6. Распакуй ZIP из Artifacts — внутри будет `app-debug.apk`.

Workflow уже добавлен в `.github/workflows/build-apk.yml`. Он собирает debug APK; для установки на телефон обычно достаточно этого файла.
