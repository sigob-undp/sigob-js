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
 * @fileOverview Extensiones de sigob$ para extender kendo.ui.Grid con funcionalidades específicas de SIGOB
 * @namespace sigob$
 * @module sigob.grilla
 * @description
 * Extiende el objeto kendo.ui.Grid para incorporar operaciones y eventos de uso frecuente en sistemas SIGOB.
 * Permite adaptar el layout según el dispositivo, gestionar la selección y destacar registros, y optimizar el manejo de eventos.
 * 
 * @example
 * // Inicialización típica:
 * $("#miGrilla").kendoGrid({
 *   selectable: true,
 *   // ...otras opciones...
 * });
 * // Acceso a métodos extendidos:
 * var grilla = $("#miGrilla").data("kendoGrid");
 * var seleccion = grilla.obtenerSeleccion();
 */
var sigob$ = (function (sigob$, $, kendo) {
  'use strict';

  // Constantes para nombres de eventos
  const EVENTO_ABRIR_REGISTRO = 'abrirRegistro';
  const EVENTO_ENLAZAR_MODELO = 'enlazarModelo';
  const EVENTO_CLICK = 'click.sigob.grilla';
  const EVENTO_DOBLE_CLICK = 'dblclick.sigob.grilla';
  const PREFIJO_EVENTO_RESIZE = 'resize.sigob.grilla.';

  // Definir una constante para $(window)
  const $window = $(window);

  // referencia a prototipo de la grilla Kendo
  const _prototipo = kendo.ui.Grid.fn;

  // se agrega a la lista oficial de eventos el evento 'abrirRegistro'
  _prototipo.events.push(EVENTO_ABRIR_REGISTRO);
  _prototipo.events.push(EVENTO_ENLAZAR_MODELO);

  /**
   * Clase extendida de kendo.ui.Grid para SIGOB.
   * @class Grilla
   * @extends kendo.ui.Grid
   * @hideconstructor
   */
  const Grilla = kendo.ui.Grid.extend({
    _modeloGrilla: null,
    _modeloToolbar: null,
    _resizeHandlerGrilla: null,
    _handleRegistroEvent: null,

    /**
     * Inicializa la instancia de la grilla.
     * Adapta el layout para dispositivos móviles y configura eventos personalizados.
     * @param {HTMLElement} element Elemento DOM donde se inicializará la grilla.
     * @param {Object} options Opciones de configuración de la grilla.
     */
    init: function (element, options) {
      // si es un dispositivo móvil, se fuerza el modo "stacked"
      if (kendo.matchesMedia("xs") && options.dataLayoutMode !== "stacked") {
        options.dataLayoutMode = "stacked";
        options.stackedLayoutSettings = { cols: 1 };
      }

      _prototipo.init.call(this, element, options); // "inherited Create"

      // usar un id único para el elemento si no tiene uno, que será utilizado para definir eventos específicos
      // para esta grilla
      let id = this.element.attr("id");
      if (!id) {
        id = kendo.guid();
        this.element.attr("id", id);
      }

      // si la grilla es seleccionable, se enlaza el evento correspondiente con 'abrirRegistro'
      if (options.selectable && !options.editable) {
        this._configurarEventoAbrir();
      }

      // configurar evento de resize para adaptar layout según tamaño de pantalla
      this._configurarResize();
    },

    /**
     * Configura el evento apropiado para abrir un registro (click en móviles, dblclick en desktop).
     * Limpia eventos previos y asigna el manejador adecuado según el dispositivo.
     * @private
     */
    _configurarEventoAbrir: function () {
      if (this.content) {
        // Limpiar cualquier evento de clic/doble clic
        this.content.off(EVENTO_CLICK).off(EVENTO_DOBLE_CLICK);

        // Usar función nombrada para evitar problemas de contexto y mejorar performance
        this._handleRegistroEvent = this._abrirRegistro.bind(this);

        this.content.on(kendo.support.mobileOS ? EVENTO_CLICK : EVENTO_DOBLE_CLICK, this._handleRegistroEvent);
      }
    },

    /**
     * Limpia recursos utilizados por la grilla para evitar memory leaks.
     * Elimina eventos de resize y de selección.
     * @override
     */
    destroy: function () {
      // Eliminar el evento de resize si fue configurado
      $window.off(PREFIJO_EVENTO_RESIZE + this.element.attr("id"));

      // Limpiar referencias a eventos
      if (this._handleRegistroEvent && this.content) {
        this.content.off(EVENTO_CLICK, this._handleRegistroEvent);
        this.content.off(EVENTO_DOBLE_CLICK, this._handleRegistroEvent);
        this._handleRegistroEvent = null;
      }

      // Llamar al destructor original
      _prototipo.destroy.call(this);
    },

    /**
     * Sobrecarga al método "setOptions" usado cuando la grilla se carga de fuentes externas.
     * Reconfigura eventos de selección si corresponde.
     * @param {Object} options Nuevas opciones para la grilla.
     */
    setOptions: function (options) {
      _prototipo.setOptions.call(this, options); // inherited

      // Si la grilla es seleccionable, se enlaza el evento apropiado para abrir un registro
      if (options.selectable && !options.editable) {
        this._configurarEventoAbrir();
      }
    },

    /**
     * Sobrecarga el método refresh para enlazar modelos personalizados.
     * Dispara el evento 'enlazarModelo' y actualiza referencias internas.
     * @param {Object} e Evento de refresh.
     */
    refresh: function (e) {
      const ev = {};

      // disparar evento para enlazar modelo
      this.trigger(EVENTO_ENLAZAR_MODELO, ev);

      this._modeloGrilla = ev.modeloGrilla || this._modeloGrilla;
      this._modeloToolbar = ev.modeloToolbar || this._modeloToolbar;

      _prototipo.refresh.call(this, e); // inherited
    },

    /**
     * Dispara el evento 'abrirRegistro' si hay un registro seleccionado en la grilla.
     * @private
     * @param {Event} e Evento que dispara la acción.
     * @fires abrirRegistro
     */
    _abrirRegistro: function (e) {
      if (e && e.preventDefault) {
        e.preventDefault();
      }

      const _registros = this.select();

      if (_registros && _registros.length) {
        this.trigger(EVENTO_ABRIR_REGISTRO, {
          registro: this.dataItem(_registros[0]),
          fila: _registros[0]
        });
      }
    },

    /**
     * Devuelve lista con los datos de los registros seleccionados.
     * Filtra duplicados (por columnas "locked" o "sticky") y retorna los datos asociados.
     * @returns {Array<Object>|null} Lista de datos de registros seleccionados o null si no hay selección.
     * @example
     * var seleccionados = grilla.obtenerRegistrosSeleccionados();
     */
    obtenerRegistrosSeleccionados: function () {
      const dataSource = this.dataSource;

      if (!dataSource) {
        return null;
      }

      const registros = this.select();

      if (registros && registros.length) {
        // Usar Set para eliminar duplicados de manera más eficiente
        const uidSet = new Set();

        // Recolectar UIDs únicos
        for (let i = 0; i < registros.length; i++) {
          const uid = $(registros[i]).data("uid");
          if (uid) {
            uidSet.add(uid);
          }
        }

        // Convertir Set a Array y mapear a registros de datos
        if (uidSet.size > 0) {
          return Array.from(uidSet).map(uid => dataSource.getByUid(uid));
        }
      }

      return null;
    },

    /**
     * Obtiene los datos del primer registro seleccionado.
     * @returns {Object|null} Datos del registro seleccionado o null si no hay selección.
     * @example
     * var registro = grilla.obtenerSeleccion();
     */
    obtenerSeleccion: function () {
      const registros = this.select();

      if (registros && registros.length) {
        return this.dataItem(registros[0]);
      }

      return null;
    },

    /**
     * Configura el evento de resize para adaptar el layout de la grilla según el tamaño de pantalla.
     * Utiliza throttling para mejorar el rendimiento.
     * @private
     */
    _configurarResize: function () {
      // Usar un namespace único por elemento para facilitar la limpieza
      const eventNS = PREFIJO_EVENTO_RESIZE + this.element.attr("id");

      // Eliminar evento anterior si existiera
      $window.off(eventNS);

      const that = this;

      // Crear función una sola vez para evitar crear closures en cada resize
      this._resizeHandlerGrilla = function () {
        that.resize(true);

        let opciones = that.getOptions();

        const esXS = kendo.matchesMedia("xs");
        const modo = esXS ? "stacked" : "columns";
        if (opciones.dataLayoutMode !== modo) {
          //kendo.unbind(that.element); // limpiar enlaces anteriores          
          that.setOptions(esXS ? { dataLayoutMode: "stacked", stackedLayoutSettings: { cols: 1 } } : { dataLayoutMode: "columns" });

          if (that._modeloGrilla) kendo.bind(that.element, that._modeloGrilla);
          if (that._modeloToolbar) kendo.bind(that.element.find(".k-grid-toolbar"), that._modeloToolbar);

          if (!opciones.autoBind) {
            that.refresh();
          }

          kendo.resize(that.element, true);
        }
      };

      // Asignar nuevo evento de resize con throttling para mejorar rendimiento
      $window.on(eventNS, $.throttle ?
        $.throttle(250, this._resizeHandlerGrilla) :
        this._resizeHandlerGrilla
      );
    },

    /**
     * Reenlaza el modelo de la grilla y toolbar después de un cambio que requiera actualizar los enlaces (ej. cambio de idioma).
     * Limpia los enlaces anteriores, reconfigura las opciones para adaptar el layout, y vuelve a enlazar los modelos.
     * Si la grilla no está configurada para autoBind, se llama a refresh para actualizar la vista.
     * @private
     */
    _reenlazarModelo: function () {
      const opciones = this.getOptions();

      //kendo.unbind(this.element); // limpiar enlaces anteriores

      this.setOptions(opciones); // reconfigurar opciones para asegurar que el layout se adapte al nuevo tamaño

      if (this._modeloGrilla) kendo.bind(this.element, this._modeloGrilla);
      if (this._modeloToolbar) kendo.bind(this.element.find(".k-grid-toolbar"), this._modeloToolbar);

      if (!opciones.autoBind) {
        this.refresh();
      }
    },

    /**
     * Ajusta la altura del contenido de la grilla.
     * Útil cuando la grilla se inicializa en contenedores ocultos (display:none).
     * Puede llamarse desde el evento 'dataBound'.
     * @param {Number} [delta] Pixels de altura que se desea quitar al contenido. Si no se indica, se usa la posición "top" del div de contenido.
     * @param {Boolean} [monitorear] Indica si se debe monitorear los cambios de tamaño del navegador.
     */
    ajustarContenido: function (delta, monitorear) {
      if (delta === undefined || delta === null) {
        delta = this.content.position().top;
      }

      this.content.height(this.element.height() - delta);

      if (monitorear) {
        this._configurarResize();
      }
    },

    /**
     * Destaca en la grilla la fila del registro dado.
     * Hace visible la fila y la resalta temporalmente.
     * @param {Object} registro Registro a destacar (debe tener propiedad uid o ser identificable por dataSource).
     * @returns {Boolean} true si se pudo destacar, false en caso contrario.
     * @example
     * grilla.destacar(registro);
     */
    destacar: function (registro) {
      if (!registro) {
        return false;
      }

      let uid = registro.uid; // atributo uid del registro a destacar

      if (!uid) {
        // no se entregó el id único, así que se debe primero encontrar el item del registro
        uid = this.dataSource.get(registro);

        if (!uid) {
          return false;
        }
      }

      // Mejorar rendimiento usando un selector más específico directamente en tbody
      const fila = this.tbody.find("tr[data-uid='" + uid + "']");

      if (fila.length) {
        // se hace visible el registro y se destaca por 2 segundos
        fila[0].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        this.highlight(fila);
        return true;
      }

      return false;
    },

    /**
     * Devuelve las columnas visibles en la grilla.
     * @returns {Array<Object>} Lista de columnas visibles.
     * @example
     * var visibles = grilla.columnasVisibles();
     */
    columnasVisibles: function () {
      return this.columns.filter(column => !column.hidden);
    }
  });

  // inscribir la grilla modificada entre los controles Kendo
  kendo.ui.plugin(Grilla);

  return sigob$;
})(window.sigob$ || {}, window.jQuery, window.kendo);