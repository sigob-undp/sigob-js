/*?********************************LICENSE**************************************** 
 * 
 * Copyright 1992-2019 PROYECTO PNUD-SIGOB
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
 * @fileoverview Extensiones de sigob$ para implementar ajustes y sobrecargas a componentes JS de Bootstrap 5 / Tabler
 * @namespace sigob$
 * @module sigob.tabler
 */
var sigob$ = (function (sigob$, $, kendo, bs) {
  'use strict';
  
  // Cacheo de selectores comunes para mejorar rendimiento
  const $body = $('html,body');
  const $window = $(window);
  
  /**
   * Sobrecarga de método _enforceFocus de modal Bootstrap.
   * @description Evita que se cierren componentes Kendo UI que usan popups
   * (DropDownList, ComboBox, DateTimePicker, etc.). La ventana modal BS tiene este método 
   * para evitar que mientras está desplegada se active un elemento que esté fuera del 
   * <div> de la ventana. Como los componentes Kendo UI que muestran popups las crean 
   * dinámicamente, como elementos <div> que se agregan al <body> y que por tanto están 
   * fuera del modal, cada vez que el usuario abre un popup la BS la cierra inmediatamente, 
   * y la vuelve inutilizable.
   */
  bs.Modal.prototype._enforceFocus = function () {
    $(document)
      .off('focusin.bs.modal') // Elimina handlers previos para evitar duplicados
      .on('focusin.bs.modal', (e) => {
        // Condiciones originales de Bootstrap
        if (document !== e.target &&
            this._element !== e.target &&
            $(this._element).has(e.target).length === 0) 
        {
          // Optimización: solo se crea la referencia jQuery si se cumplen las condiciones anteriores
          const $target = $(e.target);
          
          // Condiciones adicionales para Kendo: no realizar focus si es un componente Kendo
          if (!$target.hasClass('k-textbox') && !$target.hasClass('k-widget')) {
            this._element.focus();
          }
        }
      });
  };

  /**
   * Referencia al método show original del componente collapse de Bootstrap
   * @type {Function}
   * @private
   */
  const _original_CollapseShow = bs.Collapse.prototype.show;

  /**
   * Sobrecarga del método "show" del componente "collapse" de Bootstrap.
   * @description Despliega el elemento "card" activo de un colapsable centrado
   * verticalmente en la página. Esto evita tener que adjuntar un evento
   * 'show.bs.collapse' en todas las vistas donde se quiera usar un Collapse.
   */
  bs.Collapse.prototype.show = function () {
    // IMPORTANTE: primero se llama al método original o el Collapse no funcionará
    _original_CollapseShow.call(this);

    // Notificación de redimensionamiento a componentes que dependen del tamaño
    $window.trigger("resize.sigob.grilla");

    // Referencia al elemento ".collapse" que se acaba de mostrar
    const $elemento = $(this._element);
    
    // Obtener "card" más cercana que contiene el ".collapse" actual
    const $card = $elemento.closest('.card');

    if ($card.length) {
      /**
       * Función que ajusta la posición de la card para hacerla visible
       * @private
       */
      const ajustarPosicion = () => {
        // Se posiciona la $card verticalmente al tope de la ventana de forma animada
        $body.animate({
          scrollTop: $card.offset().top
        }, 500);
      };

      // Utilizamos 'one' para asegurar que el handler se ejecute solo una vez y se elimine después
      $elemento.one('shown.bs.collapse', ajustarPosicion);
    }
  };

  return sigob$;
})(window.sigob$ || {}, window.jQuery, window.kendo, window.bootstrap || window.tabler);
