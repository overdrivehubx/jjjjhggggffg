# Как получить «TrollSpeed, но по RUN и с твоим ImGui-меню»

Идея: **форкнуть TrollSpeed** (MIT) и заменить только слой отрисовки — весь
хрупкий плюмбинг (root-spawn, HID-колбэк, host окна над SpringBoard, entitlements)
оставить как есть. Ниже — что именно менять.

## 1. Права (entitlements)
Возьми `app/entitlements.plist` (это ровно набор прав TrollSpeed) и поменяй
`application-identifier` на свой bundle id. Тот же id пропиши в `control` и
`Info.plist`. TrollStore подпишет бинарь этими правами — отсюда и «те же права»:
окно поверх всего + глобальные HID-события + no-sandbox.

## 2. Отрисовка: вместо лейбла скорости — ImGui
В форке HUD рисуется в `HUDRootViewController`. Замени его содержимое на наш
`ImGuiHUDViewController`:

- либо сделай `ImGuiHUDViewController` рутовым VC HUD-окна (`HUDMainWindow`);
- либо добавь его как child VC поверх и убери подписку на сетевую статистику
  (`TSEventFetcher`, `HUDBackdropLabel`) — они больше не нужны.

Наш VC держит `CAMetalLayer` + `CADisplayLink` и каждый кадр зовёт `Menu::Draw()`.

## 3. Запуск сразу в HUD по RUN
У TrollSpeed `main()` в `HUDApp.mm`:
- без аргументов → конфиг-приложение с тумблером;
- с `-hud` → сам HUD.

Чтобы RUN сразу открывал меню, в ветке «без аргументов» вместо показа
`MainApplication` спавни HUD и выходи. В TrollSpeed запуск HUD делает хелпер
(ищи `-hud` и функцию запуска в `HUDHelper.mm` / `MainApplicationDelegate.mm`) —
вызови её из точки входа:

```objc
// HUDApp.mm, ветка argc <= 1
if (!IsHUDEnabled()) SetHUDEnabled(YES);   // включить, как делает тумблер
return 0;                                    // HUD уже спавнится хелпером как root
```

Если хочешь оставить и конфиг-экран — не трогай `main()`, а просто в тумблере
по умолчанию запускай HUD. «Чисто по RUN» = вариант выше.

## 4. Тач в фоне (важно)
HUD-окно работает в фоне, поэтому обычный `touchesBegan` может не приходить —
TrollSpeed ловит ввод через `BKSHIDEventRegisterEventCallback` (см. `-hud` ветку
в `HUDApp.mm`). Два пути:
- **Проще:** окно host'ится как интерактивное (accessibility-window-hosting) —
  тогда работает штатный `touchesBegan/Moved/Ended` из `ImGuiHUDViewController`.
- **Как в TrollSpeed:** в HID-колбэке конвертируй `IOHIDEventGetType ==
  kIOHIDEventTypeDigitizer` в координаты и корми в ImGui теми же
  `io.AddMousePosEvent / AddMouseButtonEvent`, что и в нашем VC.

## 5. Makefile
Добавь в `*_FILES` форка:
```
imgui/imgui.cpp imgui/imgui_draw.cpp imgui/imgui_tables.cpp imgui/imgui_widgets.cpp \
imgui/backends/imgui_impl_metal.mm \
menu/Menu.cpp app/ImGuiHUDViewController.mm
```
И фреймворки: `Metal QuartzCore` (UIKit уже есть). ImGui положи как
сабмодуль (`git submodule add https://github.com/ocornut/imgui`).

## Итог
- Права — из `app/entitlements.plist` (идентичны TrollSpeed).
- Персистентность/root/HID — из форка TrollSpeed, не трогаем.
- Контент — `ImGuiHUDViewController` → `Menu::Draw()` (тема + твои вкладки).
- RUN → сразу поднимается меню.
