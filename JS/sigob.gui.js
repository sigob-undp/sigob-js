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
 * @fileOverview Extensiones a sigob$ con implementación de funciones para mostrar mensajes 
 * y desplegar cualquier tipo de interfaz de usuario interactiva.
 * @namespace sigob$
 * @module sigob.gui
 */
var sigob$ = (function (sigob$, window, $, kendo, undefined) {
  'use strict';

  // Constantes para eventos y acciones
  const RESIZE = 'resize.sigob.gui', 
        CIERRE_MODELO = 'cierre_modelo',
        ACEPTAR = 'ok', 
        GUARDAR = 'guardar', 
        CANCELAR = 'cancelar', 
        VOLVER = 'volver', 
        ELIMINAR = 'eliminar';

  /**
   * Plantilla única para la ventana modal de prompt
   * @private
   */
  const _plantillaModalPrompt = 
    `<div class="modal ficha-datos modal-content m-0">
        <div class="modal-header #:clase#">
          <h4 class="modal-title"><i class="#:icono# fa-lg"></i>#=titulo#</h4>
        </div>
        <div class="modal-body">
          # if (data.subtitulo) {#
          <h6>#=subtitulo#</h6>
          # }#
          # if (data.instrucciones) {#
          <small class="#:instrucciones.clase#"><i class="#:instrucciones.icono# fa-lg fa-fw"></i>#=instrucciones.texto#</small>
          # }#
          # if (data.simple) {#
          <input type="text" data-bind="value:texto" class="form-control"/>
          # } else if (data.memo) {#
          <textarea data-bind="value:texto" class="form-control"
                    style="height: 250px;"></textarea>
          # } else {#
          <textarea data-role="editor"
                    data-tools="['bold',
                                   'italic',
                                   'underline',
                                   'strikethrough',
                                   'justifyLeft',
                                   'justifyCenter',
                                   'justifyRight',
                                   'justifyFull',
                                   'insertUnorderedList',
                                   'insertOrderedList']"
                    data-bind="value:texto"
                    style="height: 250px;"></textarea>
          # } #
        </div>
        <div class="modal-footer">
          # for (let boton of botones) { #
          <button type="button" class="btn #:boton.clase# ms-2" #=boton.atributos#><i class="#:boton.icono# fa-lg"></i><span>#=boton.texto#</span></button>
          # } #
        </div>
      </div>`;

  /**
   * Definición de botones predefinidos - creados una sola vez
   * @private
   */
  const _botonesPrompt = {
    [ACEPTAR]: {
      clase: 'btn-primary',
      texto: '{{Aceptar}}',
      icono: 'fas fa-check',
      atributos: '',
      binding: 'click:guardar'
    },
    [GUARDAR]: {
      clase: 'btn-primary',
      texto: '{{Guardar cambios}}',
      icono: 'fas fa-save',
      atributos: '',
      binding: 'click:guardar'
    },
    [CANCELAR]: {
      clase: 'btn-warning',
      texto: '{{Cancelar}}',
      icono: 'fas fa-times-circle',
      atributos: 'data-toggle="window"',
      binding: ''
    },
    [VOLVER]: {
      clase: 'btn-info',
      texto: '{{Volver}}',
      icono: 'fas fa-undo',
      atributos: 'data-toggle="window"',
      binding: ''
    },
    [ELIMINAR]: {
      clase: 'btn-danger',
      texto: '{{Eliminar}}',
      icono: 'fas fa-trash-alt',
      atributos: '',
      binding: 'click:eliminar'
    }
  };

  /**
   * Plantilla compilada para el panel de avisos - mejora rendimiento al evitar recrearla
   * @private
   */
  const _plantillaAvisos = $('<div class="panel-avisos"><div class="alert text-white"><i></i><span></span><button type="button" class="btn-close close" style="position:absolute;right:16px;top:16px"></button></div></div>');

  /**
   * Componente GUI para operaciones de interfaz de usuario
   * @namespace sigob$.GUI
   */
  sigob$.GUI = (function () {
    // Referencias cacheadas para mejorar rendimiento
    const $window = $(window),
          $body = $(document.body);
          
    let _panelAvisos = null,
        _resizeHandlers = new Map(); // Mapa para gestionar handlers de resize

    /**
     * Método para limitar la frecuencia de ejecución de funciones (debounce)
     * @private
     * @param {Function} func - Función a ejecutar
     * @param {number} delay - Tiempo de espera en milisegundos
     * @returns {Function} Función con control de frecuencia
     */
    const _debounce = (func, delay) => {
      let timeout;
      return function() {
        const context = this;
        const args = arguments;
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(context, args), delay);
      };
    };

    return {
      /**
       * Muestra un mensaje de aviso en un panel animado que aparece desde la parte superior
       * de la pantalla. El aviso puede ser de diferentes tipos (info, ok, warning, error)
       * y aparecerá con estilos e iconos diferentes según el tipo utilizado.
       * @param {string} aviso - Texto del aviso a mostrar
       * @param {string} tipo - Tipo de aviso ("info" [predeterminado], "ok", "warning" o "error")
       */
      mostrarAviso: function (aviso, tipo) {
        aviso = aviso || "";
        let alerta, clase = 'alert text-white alert-', icono = 'fas fa-2x fa-', duracion = 7000;

        // Si el panel no existe, lo creamos reutilizando la plantilla
        if (!_panelAvisos) {
          _panelAvisos = _plantillaAvisos.clone().appendTo($body);
          _panelAvisos.find('button').on('click', () => {
            clearTimeout(_panelAvisos.data('timer'));
            _panelAvisos.stop(true, true).fadeOut(500);
          });
        } else {
          clearTimeout(_panelAvisos.data("timer"));
        }

        alerta = _panelAvisos.children('div');

        // Determinar clase e icono según el tipo
        switch (tipo) {
          case "error":
            clase += 'danger';
            icono += 'exclamation-circle';
            duracion = 10000;
            break;

          case "warning":
            clase += 'warning';
            icono += 'exclamation-triangle';
            duracion = 10000;
            break;

          case "ok":
            clase += 'success';
            icono += 'check-circle';
            duracion = 6000;
            break;

          default:// "info"
            clase += 'info';
            icono += 'info-circle';
            break;
        }

        alerta.attr('class', clase).children('i').attr('class', icono);
        alerta.children('span').html(aviso);

        // Detener cualquier animación en curso para iniciar las nuevas
        _panelAvisos.stop(true, true).fadeIn(500);
        _panelAvisos.data('timer', setTimeout(() => _panelAvisos.fadeOut(500), duracion));
      },

      /**
       * Oculta el panel de avisos si está visible
       */
      ocultarAviso: function () {
        if (_panelAvisos && _panelAvisos.is(":visible")) {
          clearTimeout(_panelAvisos.data('timer'));
          _panelAvisos.stop(true, true).fadeOut(500);
        }
      },

      /**
       * Limpia los restos de elementos DOM que pueden quedar tras cerrar una ventana modal
       * de Bootstrap. Esto es útil cuando se cierran ventanas modales mediante AJAX.
       */
      quitarModalBootstrap: () => {
        if ($('.modal-open').length) {
          $body.removeClass('modal-open');
          $('.modal-backdrop').remove();
        }
        $body.removeClass('drawer-open'); // JUNIO 2024 - se quita la clase que deja activa el BS Drawer
      },

      /**
       * Destaca visualmente uno o más elementos HTML mediante un efecto de resaltado amarillo
       * que se desvanece. Útil para señalar al usuario dónde debe prestar atención.
       * @param {string|object} elementos - Selector jQuery o elemento(s) DOM a destacar
       * @param {number} duracion - Duración en milisegundos del efecto de desvanecimiento (default: 2000)
       */
      destacar: function (elementos, duracion = 2000) {
        $(elementos).each(function () {
          const $elemento = $(this);
          const pos = $elemento.offset();
          const width = $elemento.outerWidth();
          const height = $elemento.outerHeight();
          
          // Crear y animar el elemento highlight
          $("<div></div>")
            .css({
              position: "absolute",
              left: pos.left,
              top: pos.top,
              width,
              height,
              backgroundColor: "#ffff99",
              opacity: ".8",
              zIndex: "9999999"
            })
            .appendTo($body)
            .fadeOut(duracion, function() {
              $(this).remove(); // Asegurar limpieza del DOM
            });
        });
      },

      /**
       * Muestra un panel de espera global en la pantalla mientras se realiza alguna operación.
       * @param {string} mensaje - Mensaje a mostrar en el panel de espera
       */
      mostrarEspera: function (mensaje) {
        kendo.ui.progress.messages.loading = mensaje;
        kendo.ui.progress($body, true);
      },

      /**
       * Oculta el panel de espera global mostrado previamente con mostrarEspera()
       */
      ocultarEspera: function () {
        kendo.ui.progress($body, false);
      },

      /**
       * Muestra un cuadro de diálogo de alerta modal usando Kendo UI Alert
       * @param {string} mensaje - Mensaje a mostrar
       * @param {string} titulo - Título de la ventana (default: "Información")
       */
      alert: function (mensaje, titulo = "{{Información}}") {
        $("<div></div>")
          .kendoAlert({
            title: titulo,
            content: mensaje
          })
          .data("kendoAlert")
          .open();
      },

      /**
       * Muestra un cuadro de diálogo de confirmación modal usando Kendo UI Confirm.
       * Devuelve una promesa que se resuelve si el usuario acepta, o se rechaza si cancela.
       * @param {string} mensaje - Mensaje de confirmación
       * @param {string} titulo - Título de la ventana (default: "Confirmar")
       * @param {string} textoSi - Texto del botón de aceptar (default: "Sí")
       * @param {string} textoNo - Texto del botón de cancelar (default: "No")
       * @returns {Promise} Promesa que indica la acción del usuario
       */
      confirm: function (mensaje, titulo = "{{Confirmar}}", textoSi = "{{Sí}}", textoNo = "{{No}}") {
        return $("<div></div>")
          .kendoConfirm({
            title: titulo,
            content: mensaje,
            messages: { okText: textoSi, cancel: textoNo }
          })
          .data("kendoConfirm")
          .open()
          .result;
      },

      /**
       * Muestra una ventana modal de entrada de texto (prompt) con formato avanzado.
       * Permite usar texto simple, texto multilínea o texto con formato usando un editor Kendo. Si "simple" y "memo" no están en las opciones de configuración o son false, el prompt de forma predeterminada pedirá un texto con formato HTML
       * @param {Object} configuracion - Objeto con opciones de configuración del prompt
       * @param {string} [configuracion.titulo="Información"] - Título de la ventana
       * @param {string} [configuracion.clase=""] - Clase CSS para personalizar la ventana
       * @param {string} [configuracion.icono="fas fa-info-circle"] - Icono FontAwesome a mostrar
       * @param {string} [configuracion.texto=""] - Texto inicial del campo
       * @param {boolean} [configuracion.simple] - Si es true, se usa un campo de texto simple
       * @param {boolean} [configuracion.memo] - Si es true, se usa un campo de texto multilínea. La opción "simple" tiene precedencia sobre "memo"
       * @param {Object|string} [configuracion.instrucciones] - Texto o configuración para instrucciones que serán desplegadas sobre el editor de texto de la ventana.
       * @param {Array} [configuracion.botones] - Array de botones a mostrar
       * @returns {Object} Control de ventana Kendo
       */
      prompt: function (configuracion) {
        // Valores predeterminados
        configuracion = $.extend({
          clase: "",
          titulo: "{{Información}}",
          icono: "fas fa-info-circle",
          texto: ""
        }, configuracion);

        // Configuración de instrucciones
        if (configuracion.instrucciones) {
          if (typeof configuracion.instrucciones === 'string') {
            configuracion.instrucciones = {
              clase: "text-muted",
              icono: "fas fa-info-circle",
              texto: configuracion.instrucciones
            };
          } else {
            configuracion.instrucciones = $.extend({
              clase: "text-muted",
              icono: "fas fa-info-circle"
            }, configuracion.instrucciones);
          }
        }

        // Botones predeterminados si no hay
        if (!configuracion.botones || !configuracion.botones.length) {
          configuracion.botones = [ACEPTAR, CANCELAR];
        }

        // Procesar botones
        const _botones = [];
        for (let boton of configuracion.botones) {
          if (typeof boton === 'string') {
            boton = _botonesPrompt[boton];
          } else {
            boton = $.extend({ clase: "k-info", atributos: "", binding: "" }, boton);
          }

          if (boton.click) {
            boton.binding = "click:" + boton.click;
          }

          if (boton.binding.length) {
            boton.atributos += ` data-bind="${boton.binding}"`;
          }

          _botones.push(boton);
        }
        configuracion.botones = _botones;

        // Crear contenido usando la plantilla
        const _modal = kendo.template(_plantillaModalPrompt)(configuracion);

        // Crear ventana modal
        return this.modal({
          plantilla: _modal,
          titulo: false,
          actions: [],
          modelo: kendo.observable(configuracion)
        });
      },

      /**
       * Crea y muestra una ventana modal con contenido estático o cargado por AJAX desde una url remota.
       * @param {Object} configuracion - Objeto con las opciones de configuración
       * @param {string} [configuracion.plantilla] - Contenido HTML a mostrar en la ventana
       * @param {string} [configuracion.url] - URL desde la que cargar el contenido por AJAX
       * @param {string|boolean} [configuracion.titulo] - Título de la ventana. Si no está presente o es false, la ventana no tendrá título ni bordes.
       * @param {Array} [configuracion.actions=['Close']] - Acciones permitidas en la ventana
       * @param {boolean} [configuracion.draggable=false] - Si la ventana puede arrastrarse
       * @param {boolean} [configuracion.resizable=false] - Si la ventana es redimensionable
       * @param {string} [configuracion.size="auto"] - Tamaño de la ventana (small, medium, large, auto)
       * @param {number} [configuracion.minWidth=300] - Ancho mínimo en píxeles
       * @param {number} [configuracion.minHeight=200] - Altura mínima en píxeles
       * @param {boolean} [configuracion.maximizada=false] - Si la ventana se muestra maximizada
       * @param {boolean} [configuracion.delay=false] - Si la ventana se muestra con un retraso de 500ms para evitar parpadeos en cargas rápidas
       * @param {Object} [configuracion.modelo] - Modelo Kendo Observable para enlazar a la ventana (usando kendo.bind) una vez que haya sido desplegada
       * @param {Function} [configuracion.onCierre] - Función a llamar cuando se cierra la ventana
       * @returns {Object} Control de ventana Kendo generada
       */
      modal: function (configuracion) {
        const $ventana = $("<div>" + (configuracion.plantilla ?? "") + "</div>");
        let _url = configuracion.url;

        // Pre-procesar URL si es necesario
        if (_url) {
          if (_url.startsWith(sigob$.SIGOB_RUTA)) {
            _url = _url.replace(sigob$.SIGOB_RUTA, sigob$.parametros.recursos[sigob$.SIGOB_RUTA]);
          } else if (_url.startsWith(sigob$.COMUN_RUTA)) {
            _url = _url.replace(sigob$.COMUN_RUTA, sigob$.parametros.recursos[sigob$.COMUN_RUTA]);
          }
        }

        // Crear ventana Kendo
        const ventana = $ventana.kendoWindow({
          modal: true,
          actions: configuracion.actions || ['Close'],
          draggable: !!configuracion.draggable,
          resizable: !!configuracion.resizable,
          title: configuracion.titulo,
          size: configuracion.size ?? "auto",
          minWidth: configuracion.minWidth || 300,
          minHeight: configuracion.minHeight || 200,
          content: {
            url: _url,
            iframe: false
          },
          
          // Evento al cerrar
          close: e => {
            if (configuracion.onCierre) {
              configuracion.onCierre(e);
            }

            // resolver el Deferred asociado a la ventana para notificar del cierre a cualquier código que esté esperando
            e.sender.result.resolve(e.sender);
          },
          
          // Limpieza al desactivar
          deactivate: e => {
            const windowId = e.sender.element.attr('id');
            const _w = e.sender;
            
            // Remover handler de resize específico para esta ventana
            if (windowId && _resizeHandlers.has(windowId)) {
              $window.off(RESIZE + '.' + windowId);
              _resizeHandlers.delete(windowId);
            }

            // Limpiar bindings
            if (configuracion.modelo) {
              configuracion.modelo.unbind(CIERRE_MODELO);
            }

            // Limpiar y destruir
            kendo.unbind(_w.wrapper);
            _w.destroy();
          },
          
          // Al refrescar contenido
          refresh: e => {
            const _w = e.sender;
            const windowId = 'modal_' + Date.now();
            _w.element.attr('id', windowId);

            // Enlazar modelo
            if (configuracion.modelo) {
              configuracion.modelo.bind(CIERRE_MODELO, () => _w.close());
              kendo.bind(_w.wrapper, configuracion.modelo);

              if (configuracion.modelo.enlaceListo) {
                configuracion.modelo.enlaceListo(_w.element);
              }
            }

            // Maximizar o centrar según configuración
            if (configuracion.maximizada) {
              _w.maximize();
            } else {
              // Handler debounced de resize para mejorar rendimiento
              const centerHandler = _debounce(() => _w.center(), 100);
              _resizeHandlers.set(windowId, centerHandler);
              $window.on(RESIZE + '.' + windowId, centerHandler);

              if (configuracion.delay) {
                setTimeout(() => _w.center(), 1000); // Trigger inicial con retraso para asegurar centrado después de cualquier ajuste de tamaño inicial del contenido
              }
              else
                _w.center();
            }

            // Configurar botones de cierre
            _w.wrapper
              .find('[data-toggle="window"],.k-window-cierre')
              .on("click", e => {
                e.preventDefault();
                _w.close();
              });

            // si hay algún elemento en el contenido de la ventana que tiene el atributo "data-focus", se le intenta dar el foco luego de 1/2 segundo. La demora
            // es necesaria porque los navegadores impiden que se cambie el foco programáticamente durante transiciones visuales (mostrar/ocultar/animar elementos)
            if (_w.wrapper.find("[data-focus]").length) {
              setTimeout(() => {
                const _input = _w.wrapper.find("[data-focus]");
                _input.focus();
                _input.trigger("focus");
              }, 300);
            }
          }
        }).data("kendoWindow");

        // se crea un Deferred que actuará como promesa de cierre de la ventana, y que podrá ser usado por código que
        // necesita esperar a que la ventana se cierre dentro de un bloque Promise o async/await
        ventana.result = $.Deferred();

        ventana.open();

        return ventana;
      },

      /**
       * Configura un editor Kendo para que sea de solo lectura
       * @param {Object} idEditor - Objeto con la propiedad 'id' que identifica el editor
       */
      ponerEditorTextoSoloLectura: function (idEditor) {
        if (!idEditor || !idEditor.id) return;
        
        const editor = $("#" + idEditor.id).data("kendoEditor");
        if (editor && editor.body) {
          $(editor.body).removeAttr("contenteditable");
        }
      },

      /**
       * Genera un texto descriptivo sobre la cantidad de registros en un DataSource Kendo,
       * con información adicional si hay filtros aplicados.
       * @param {Object} dataSource - DataSource de Kendo UI
       * @param {string} sujeto - Término usado para describir los registros (default: "registros")
       * @returns {string} Texto descriptivo con la cantidad de registros
       */
      textoResumenDataSource: function (dataSource, sujeto = "{{registros}}") {
        if (!dataSource || !dataSource.data) return `{{No hay ${sujeto}.}}`;
        
        const _registros = dataSource.data().length;
        
        if (_registros) {
          const _filtro = dataSource._filter;
          
          if (_filtro) {
            const _filtrados = dataSource.flatView().length;
            
            if (_registros != _filtrados) {
              return `{{Hay <b>${_filtrados}</b> ${sujeto} que cumplen con el filtro, de ${_registros} en total.}}`;
            }
          }
          
          return `{{Hay <b>${_registros}</b> ${sujeto}.}}`;
        }
        
        return `{{No hay ${sujeto}.}}`;
      },

      /**
       * Ajusta automáticamente la altura de una grilla Kendo para aprovechar
       * el espacio vertical disponible en la ventana.
       * @param {Object} grilla - Objeto de grilla Kendo
       */
      ajustarAltoGrilla: function (grilla) {
        if (!grilla) return;
        
        const contenido = grilla.content; // contenido de la grilla: tiene las tablas de la grilla
        const tbody = grilla.tbody; // tbody de la tabla de registros de la grilla
        const delta = grilla.footer ? (grilla.footer.height() || 0) : 0; // margen de espacio final que se debe respetar al ajustar la altura
        
        this.ajustarAlturaElemento(contenido, delta, tbody, grilla);
      },

      /**
       * Ajusta la altura de un elemento para aprovechar el espacio vertical disponible
       * en la ventana. El elemento se redimensiona automáticamente cuando cambia el tamaño de la ventana.
       * @param {Object} elemento - Elemento jQuery o selector
       * @param {number} delta - Ajuste adicional en píxeles a restar de la altura
       * @param {Object} referencia - Elemento de referencia para cálculos (opcional)
       * @param {Object} controlKendo - Control Kendo al que pertenece el elemento (opcional)
       */
      ajustarAlturaElemento: function (elemento, delta = 0, referencia, controlKendo) {
        if (!elemento) return;
        
        const $elemento = $(elemento);
        referencia = referencia || $elemento;
        
        // Función de ajuste con debounce para mejor rendimiento
        const ajustarAltura = () => {
          const altura = $window.height();
          const y = $elemento.offset().top;
          
          $elemento.height(altura - y - 10 - delta);
          
          if (controlKendo) {
            if (controlKendo.lockedContent && controlKendo.lockedContent.length) {
              controlKendo.lockedContent.height(altura - y - 10 - delta);
            }
            
            controlKendo.resize(true);
          }
        };
        
        // Generar ID único para este handler
        const elementId = 'elem_' + Date.now();
        $elemento.attr('data-resize-id', elementId);
        
        // Registrar y almacenar el handler
        const debouncedHandler = _debounce(ajustarAltura, 100);
        _resizeHandlers.set(elementId, debouncedHandler);
        $window.on(RESIZE + '.' + elementId, debouncedHandler);
        
        // Trigger inicial
        setTimeout(ajustarAltura, 10);
      },

      /**
       * Limpia todos los handlers de eventos resize registrados por este módulo.
       * Útil antes de cargar una nueva vista para evitar memory leaks.
       */
      limpiarResizeInscritos: () => {
        $window.off(RESIZE);
        _resizeHandlers.clear();
      },
      
      /**
       * Limpia un handler específico de resize por su ID
       * @param {string} elementId - ID del elemento cuyo handler queremos eliminar
       */
      limpiarResizeHandler: (elementId) => {
        if (_resizeHandlers.has(elementId)) {
          $window.off(RESIZE + '.' + elementId);
          _resizeHandlers.delete(elementId);
        }
      }
    };
  })();

  // Exponer constantes públicas
  sigob$.GUI.RESIZE = RESIZE;
  sigob$.GUI.CIERRE_MODELO = CIERRE_MODELO;

  return sigob$;
})(window.sigob$ || {}, window, window.jQuery, window.kendo);//# sourceURL=sigob.gui.js