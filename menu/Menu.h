// Menu.h — drop-in ImGui menu shell. Blank tabs ready to fill.
#pragma once

namespace Menu {
// Call once per frame between ImGui::NewFrame() and ImGui::Render().
void Draw();

// Toggle visibility (e.g. bind to a button / gesture).
void Toggle();
bool IsOpen();
}
