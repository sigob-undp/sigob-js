/*?********************************LICENSE**************************************** 
 * 
 * Copyright 1992-2016 PROYECTO PNUD-SIGOB
 * 
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 * 
 *   http://www.apache.org/licenses/LICENSE-2.0
 * 
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 * *****************************************************************************
 * Developed by:
 * Alejandro Genovesi Calzada (Coordination and development)
 * Arturo Martínez Mardones
 * Romualdo Rijo Disla
 * Alejandro Lamónaca Downes
 * *****************************************************************************
 * Este software utiliza software de terceros y la lista de ellos y sus licencias
 * se incorporan en el directorio "Componentes de terceros"
 ********************************END LICENSE************************************?*/

/**
 * @fileOverview Extensiones de sigob$ para implementar soporte a temas visuales
 * @namespace sigob$
 * @module sigob.tema
 */
var sigob$ = (function (sigob$, window, $, undefined) {

  'use strict';
  // Constantes de tema
  const LIGHT = "light";
  const DARK = "dark";
  const ACTIVE = "active";
  const LOGO = "https://cdn.sigob.org/sigob-js/v1/CSS/img/sigob_xs.png";
  const LOGO_DARK = "https://cdn.sigob.org/sigob-js/v1/CSS/img/sigob_xs.dark.png";

  let _TEMA_ACTUAL = null;

  /**
   * @private
   * @function _actualizarVisual
   * @description Actualiza la apariencia visual de la aplicación según el tema seleccionado.
   */
  function _actualizarTemaVisual(tema) {
    // refrescar el logo si existe
    const logo = $('img.logo-sigob');

    if (logo.length) logo.attr('src', tema === DARK ? LOGO_DARK : LOGO);

    if (_TEMA_ACTUAL === tema) return; // Evitar cambios innecesarios
    _TEMA_ACTUAL = tema;

    document.documentElement.setAttribute('data-bs-theme', tema);
    document.body.classList.remove('theme-dark', 'theme-light');
    document.body.classList.add(`theme-${tema}`);

    const hoja = document.getElementById('tema-kendo');

    if (hoja) {
      if (tema === DARK && hoja.href.indexOf('bootstrap-4.css') !== -1) {
        hoja.href = hoja.href.replace('bootstrap-4.css', 'bootstrap-4-dark.css');
      } else if (tema === LIGHT && hoja.href.indexOf('bootstrap-4-dark.css') !== -1) {
        hoja.href = hoja.href.replace('bootstrap-4-dark.css', 'bootstrap-4.css');
      }
    }
  }

  /**
   * Extensión de sigob$ para soporte de temas visuales
   */
  sigob$.Sesion.set('tema', {
    /**
     * @property {string} temaActual - Tema visual predeterminado de la aplicación.
     * @default "light"
     */
    temaActual: LIGHT,

    /**
     * @property {string} logoActual - URL del logo según el tema actual.
     * @readonly
     */
    logoActual: function () {
      return this.get("temaActual") === DARK ? this.get("logoDark") : this.get("logo");
    },

    /**
     * @property {string} logo - URL del logo para tema claro
     */
    logo: LOGO,
    /**
     * @property {string} logoDark - URL del logo para tema oscuro
     */
    logoDark: LOGO_DARK,

    /**
     * @function cambiarTema
     * @description Alterna entre los temas claro y oscuro de la aplicación. Enlazado por MVVM.
     */
    cambiarTema: function () {
      const tema = sigob$.Sesion.tema.get("temaActual") === LIGHT ? DARK : LIGHT;

      sigob$.Sesion.tema.set("temaActual", tema);
      localStorage.setItem(`tema-${sigob$.id}`, tema);

      _actualizarTemaVisual(tema);
    },

    /**
     * @function inicializar
     * @description Inicializa el modelo, configurando el tema visual y los eventos del menú.
     */
    inicializar: function () {
      const tema = localStorage.getItem(`tema-${sigob$.id}`) || LIGHT;

      sigob$.Sesion.tema.set("temaActual", tema);

      // Configurar logos desde parámetros si están definidos, o usar los predeterminados
      const logo = sigob$.parametros.logo || LOGO;
      const logoDark = sigob$.parametros.logoDark || LOGO_DARK;

      sigob$.Sesion.tema.set("logo", logo);
      sigob$.Sesion.tema.set("logoDark", logoDark);

      _actualizarTemaVisual(tema);
      this._configurarNavegacionMenu();
    },

    /**
     * @private
     * @function _configurarNavegacionMenu
     * @description Configura los eventos para marcar el enlace activo en el menú de navegación.
     */
    _configurarNavegacionMenu: function () {
      const menu = $('.menu-usuario');

      sigob$.Navegador.bind('cambioVista', (e) => {
        _actualizarTemaVisual(sigob$.Sesion.tema.get("temaActual"));

        try {
          const item = menu.find(`a.nav-link[href='#${e.url}']`);

          if (item.length) {
            // si el item está dentro de un collapse, abrirlo
            const collapse = item.parents('.collapse');
            if (collapse.length && !collapse.hasClass('show')) {
              collapse.collapse('show');
            }

            // marcar el item como activo si no lo está
            if (!item.hasClass(ACTIVE)) {
              menu.find(`a.nav-link.${ACTIVE}`).removeClass(ACTIVE);
              item.addClass(ACTIVE);
            }

            // si el item está dentro de un offcanvas, cerrar el offcanvas
            const offCanvas = item.parents('.offcanvas');
            if (offCanvas.length && offCanvas.hasClass('show')) {
              offCanvas.offcanvas('hide');
            }
          }
        }
        catch (error) {
          console.warn("No se encontró el menú de navegación:" + e.url, error);
        }
      });
    }
  });

  // Inicializar el modelo después de que el navegador esté listo
  sigob$.Navegador.bind('inicializada', () => {
    sigob$.Sesion.tema.inicializar();
  });

  return sigob$;
})(window.sigob$ || {}, window, window.jQuery);