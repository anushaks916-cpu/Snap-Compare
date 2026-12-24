import { Component, inject } from '@angular/core';
import { Theme } from '../../services/theme';
import { AuthService } from '../../services/auth';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { Icon } from '../icon/icon';
@Component({
  styleUrl: './header.scss',
  selector: 'app-header',
  imports: [RouterLink, RouterLinkActive, Icon],
  templateUrl: './header.html',
})
export class Header {
  readonly theme = inject(Theme);
  readonly auth = inject(AuthService);
}
