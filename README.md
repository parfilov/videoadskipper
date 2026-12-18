# Video Ad Skipper

**[Download the Chrome extension](https://github.com/parfilov/videoadskipper/releases/latest/download/video-ad-skipper.zip)** · [Release notes](https://github.com/parfilov/videoadskipper/releases/latest) · [На русском](#ru)

Listen to YouTube while your hands are busy. Video Ad Skipper clicks **Skip** when the YouTube player offers it, even in a background tab. It can also mute the tab during ads and restore the sound when the break ends.

## Install in Chrome

1. Download **[video-ad-skipper.zip](https://github.com/parfilov/videoadskipper/releases/latest/download/video-ad-skipper.zip)**. On the release page, look for this file under **Assets**. GitHub’s *Source code* archives contain the whole project.
2. Extract the ZIP into a permanent folder such as `Documents/Video Ad Skipper`. Open the folder and check that you can see `manifest.json` directly inside.
3. Enter `chrome://extensions/` in Chrome’s address bar and enable **Developer mode**.
4. Click **Load unpacked** and select the folder containing `manifest.json`.
5. Reload any open YouTube tabs. Pin **Video Ad Skipper** from Chrome’s Extensions menu for quick access.

Keep the extracted folder in place. Chrome loads the extension from there. You can delete the ZIP. If Chrome reports a missing manifest, check the selected folder. If you cloned the repository, select its `extension/` subfolder.

This is a manual installation for desktop Chrome. Review the code before loading it. See [Chrome’s guide to unpacked extensions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked).

## Controls and playback

Both switches start enabled. The extension uses English by default. When Chrome’s interface is in Russian, the popup, diagnostic log and extension description switch to Russian automatically.

| Control | What it does |
| --- | --- |
| Automatically skip ads | Clicks the available Skip button. If the click has no effect, it checks that the same ad is playing and tries to seek to its end. |
| Mute ads | Mutes the entire tab during an ad break. A tab you muted yourself stays muted. |
| Skipped · No skip button | Counts confirmed skips and completed ads where no usable Skip button appeared. |
| Time saved | Estimates time saved using playback speed and the delay before the player switches. |

![Extension popup showing both switches, estimated time saved and ad counts](docs/popup-en.png)

The extension waits for YouTube to offer a skip. Ads with no skip option play through. YouTube may display a short countdown after a skip. Only the main player on desktop YouTube is supported. Shorts, YouTube Music and players embedded on other sites are outside the current scope.

## Updates and troubleshooting

To update, extract the latest ZIP and replace the extension files **in the same folder**. Open `chrome://extensions/`, click **Reload** on the extension card, then refresh YouTube. Wait for any ad break to finish before reloading. Updates are manual.

If a skip fails, open **Diagnostic log → Copy log** in the popup. Review the log before including it in a [bug report](https://github.com/parfilov/videoadskipper/issues). Mention your Chrome version and whether the tab was active, in the background or in Picture-in-Picture.

**Privacy.** The extension runs on `youtube.com` and `www.youtube.com`. It stores settings and counters locally. The last 200 diagnostic events stay in browser session storage. They include timestamps, tab numbers and player state. Page URLs and video titles are excluded. The extension sends no analytics or logs to external servers.

## Support development

If Video Ad Skipper makes listening easier, you can support development with a one-time donation.

[![PayPal](docs/support/paypal.svg)](https://www.paypal.com/paypalme/wplovers) &nbsp; [![ЮMoney](docs/support/yoomoney.svg)](https://yoomoney.ru/to/4100175735257)

[Development and release guide](docs/DEVELOPMENT.md) · [MIT License](LICENSE)

---

<a id="ru"></a>

## На русском

**[Скачать расширение для Chrome](https://github.com/parfilov/videoadskipper/releases/latest/download/video-ad-skipper.zip)** · [Что нового](https://github.com/parfilov/videoadskipper/releases/latest) · [English](#video-ad-skipper)

Слушайте YouTube, когда руки заняты. Video Ad Skipper нажимает «Пропустить», как только плеер разрешает это сделать, в том числе в фоновой вкладке. Расширение также может отключать звук на время рекламы и возвращать его после окончания блока.

### Установка в Chrome

1. Скачайте **[video-ad-skipper.zip](https://github.com/parfilov/videoadskipper/releases/latest/download/video-ad-skipper.zip)**. На странице релиза этот файл находится в разделе **Assets**. Архивы *Source code* содержат весь проект.
2. Распакуйте ZIP в постоянную папку, например `Документы/Video Ad Skipper`. Откройте её и убедитесь, что сразу видите файл `manifest.json`.
3. Введите `chrome://extensions/` в адресную строку Chrome и включите **Режим разработчика**.
4. Нажмите **Загрузить распакованное расширение** и выберите папку, в которой лежит `manifest.json`.
5. Обновите открытые вкладки YouTube. Для быстрого доступа закрепите **Video Ad Skipper** через меню расширений Chrome.

Оставьте распакованную папку на месте. Chrome загружает расширение из неё. Сам ZIP можно удалить. Если Chrome не находит манифест, проверьте выбранную папку. Если вы скачали исходники проекта, выберите вложенную папку `extension/`.

Это ручная установка для настольного Chrome. Перед установкой ознакомьтесь с кодом. Подробнее в [инструкции Chrome по загрузке распакованных расширений](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world?hl=ru#load-unpacked).

### Управление и воспроизведение

Оба переключателя по умолчанию включены и работают независимо. Если язык интерфейса Chrome русский, окно расширения, журнал и описание автоматически отображаются на русском. Для всех остальных языков используется английский.

| В окне расширения | Что означает |
| --- | --- |
| Пропускать рекламу | Расширение нажимает доступную кнопку «Пропустить». Если клик не сработал, оно проверяет, что идёт тот же рекламный ролик, и пытается перемотать его до конца. |
| Отключать звук рекламы | Звук всей вкладки отключается на время рекламного блока. Если вы сами отключили звук вкладки, он останется выключенным. |
| Пропущено · Без кнопки | Отдельно учитываются подтверждённые пропуски и завершившиеся ролики, для которых доступная кнопка пропуска так и не появилась. |
| Сэкономлено времени | Примерная экономия с учётом скорости воспроизведения и задержки до перехода к следующему ролику. |

![Переключатели автопропуска и звука, экономия времени и счётчики](docs/popup.png)

Расширение ждёт, пока YouTube разрешит пропуск. Реклама без такой возможности проигрывается до конца. После пропуска YouTube иногда показывает короткий обратный отсчёт. Сейчас поддерживается основной плеер настольной версии YouTube. Shorts, YouTube Music и встроенные плееры на других сайтах пока не поддерживаются.

### Обновление и диагностика

Обновления устанавливаются вручную. Дождитесь окончания рекламы, скачайте свежий ZIP и замените файлы **в той же папке**. Откройте `chrome://extensions/`, нажмите значок обновления на карточке расширения и перезагрузите вкладки YouTube.

Если пропуск не сработал, откройте **Журнал диагностики → Скопировать журнал**. Просмотрите записи перед отправкой в [GitHub Issues](https://github.com/parfilov/videoadskipper/issues). Укажите версию Chrome и режим просмотра — активная вкладка, фоновая или «Картинка в картинке».

**Конфиденциальность.** Расширение работает на `youtube.com` и `www.youtube.com`. Настройки и счётчики хранятся локально. Последние 200 событий журнала сохраняются на время сеанса браузера. В журнал входят время, номера вкладок и состояние плеера. Адреса страниц и названия роликов туда не попадают. Расширение не отправляет аналитику или журналы на внешние серверы.

### Поддержать проект

Если с Video Ad Skipper стало удобнее слушать YouTube, можно поддержать разработку разовым донатом.

[![PayPal](docs/support/paypal.svg)](https://www.paypal.com/paypalme/wplovers) &nbsp; [![ЮMoney](docs/support/yoomoney.svg)](https://yoomoney.ru/to/4100175735257)

[Разработка и выпуск версий](docs/DEVELOPMENT.md) · [Лицензия MIT](LICENSE)
