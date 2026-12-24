import { Component, ElementRef, effect, input, output, viewChild } from '@angular/core';
@Component({
  selector: 'app-modal',
  templateUrl: './modal.html',
  styleUrl: './modal.scss',
})
export class Modal {
  readonly open = input(false);
  readonly label = input('Dialog');
  readonly variant = input('');
  readonly closed = output();
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  constructor() {
    effect((cleanup) => {
      const dialog = this.dialog()?.nativeElement;
      if (!dialog) return;
      if (this.open()) {
        if (!dialog.open) dialog.showModal();
        const previous = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        cleanup(() => {
          document.body.style.overflow = previous;
        });
      } else if (dialog.open) dialog.close();
    });
  }
  cancel(event: Event) {
    event.preventDefault();
    this.closed.emit();
  }
  backdrop(event: MouseEvent) {
    if (event.target === this.dialog()?.nativeElement) {
      const rect = this.dialog()!.nativeElement.getBoundingClientRect();
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      )
        this.closed.emit();
    }
  }
}
