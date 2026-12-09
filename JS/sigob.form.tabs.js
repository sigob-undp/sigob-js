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
 * @fileOverview Extensiones de sigob$ para implementar un controlador de formulario 
 * que despliega secciones en pestañas (tabs)
 * @namespace sigob$
 * @module sigob.form.tabs
 */
var sigob$ = (function (sigob$, $, kendo) {
  'use strict';

  // Constantes para eventos de pestañas
  const SIGOB_TAB_ONSHOW = 'show.bs.tab.sigob';

  /// Constantes para selección de elementos para mejorar rendimiento
  const SELECTORES = {
    contenedorTabs: '.tabs-secciones',
    tabActiva: '.tab-pane.active',
    enlacesTabs: '.menu-secciones [data-bs-toggle="tab"]'
  };

  /**
   * @class TabForm
   * @memberof sigob$
   * @description Clase que implementa operaciones para manejo de pestañas de Bootstrap v4
   * en un formulario, con propiedades como _seccionActiva para mantener el nombre de la pestaña
   * activa en un formulario, y _onTabCambiado, para responder al evento cuando el usuario
   * cambia la pestaña activa
   * @returns {Object} Instancia de la clase TabForm
   */
  sigob$.TabForm = kendo.data.ObservableObject.extend({
    /**
    * sobrecarga de método enlaceListo, que en esta clase se usará para configurar el manejo
    * de las pestañas Tabs, para que el modelo JS se entere cuando el usuario cambia la sección activa
    * de la información desplegada y pueda reaccionar
    * @param {Object} elemento - Elemento HTML que contiene el formulario
    */
    enlaceListo: function (elemento) {
      this._elemento = $(elemento);
      this._inicializarTabs();
    },

    /**
     * Inicializa la configuración de las pestañas
     * @private
     */
    _inicializarTabs: function() {
      // encontrar al contenedor de Tabs
      const pageControl = this._elemento.find(SELECTORES.contenedorTabs);
      
      // encontrar la Tab activa inicialmente
      const tabActiva = pageControl.find(SELECTORES.tabActiva);

      if (tabActiva.length) {
        this._seccionActiva = '#' + tabActiva[0].id;
      }

      this._configurarEventos();
    },

    /**
     * Configura los eventos para las pestañas
     * @private
     */
    _configurarEventos: function() {
      // encontrar enlaces de menú que cambian la Tab activa
      const enlaces = this._elemento.find(SELECTORES.enlacesTabs);

      // si hay enlaces, entonces se captura el evento de cambio de Tab para poder
      // sincronizar las propiedades de _seccionActiva y _tabActiva
      if (enlaces.length) {
        // Eliminar eventos previos si existen para evitar duplicados
        enlaces.off(SIGOB_TAB_ONSHOW);
        
        const _self = this;
        // Mantener el estilo original de manejo de eventos
        enlaces.on(SIGOB_TAB_ONSHOW, (t) => {
          let _tab = $(t.target),
            _id = _tab.data("bs-target");

          // actualizar propiedades de sección y tab
          _self._seccionActiva = _id;

          // notificar el cambio de Tab
          _self._onTabCambiado();
        });
      }
    },

    /**
     * Limpieza de recursos para evitar memory leaks
     */
    destroy: function() {
      if (this._elemento) {
        this._elemento.find(SELECTORES.enlacesTabs).off(SIGOB_TAB_ONSHOW);
        this._elemento = null;
      }
    },

    /**
     * @property {string} _seccionActiva - propiedad que mantiene el ID del elemento HTML de la pestaña activa actualmente
     */
    _seccionActiva: null,

    /** 
     * @event _onTabCambiado - Evento que se dispara cuando el usuario cambia la pestaña activa
     * @description Este evento se puede sobrecargar para implementar la lógica que se desee
    */
    _onTabCambiado: function () {
      // Implementación vacía, para ser sobrecargada
    }
  });

  return sigob$;
})(window.sigob$ || {}, window.jQuery, window.kendo);