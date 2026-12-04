// =====================================================================
//  ELS 10 LLIBRES
//  - id:       NO el canvieu (és el que es guarda a Firebase).
//  - titol:    títol complet (surt a la fitxa).
//  - curt:     títol curt, per a la portada en 3D quan encara no hi ha imatge.
//  - portada:  imatge de la portada. Poseu el fitxer a la carpeta covers/ amb aquest nom.
//  - resum:    el de la contraportada (els que diuen "Afegiu..." falten).
//  - color:    color de les tapes i el llom del llibre en 3D.
// =====================================================================
window.BOOKS = [
  { id: 'l01', titol: 'Cómo sobrevivir en un mundo sobremedicado: Busca la evidencia por ti mismo',
    curt: 'Mundo sobremedicado', autor: 'Peter C. Gøtzsche', editorial: 'Roca Editorial',
    portada: 'covers/l01.jpg', color: '#f5f4ef',
    resum: "El reconocido médico e investigador Peter C. Gøtzsche destapa los intereses detrás del consumo excesivo de fármacos y ofrece herramientas prácticas para que cualquier persona pueda analizar la evidencia científica por sí misma y tomar decisiones informadas sobre su salud." },

  { id: 'l02', titol: 'Hablemos de sexo sin pelos en la lengua',
    curt: 'Hablemos de sexo', autor: 'Maite Simeón Faura', editorial: 'Llibres Parcir',
    portada: 'covers/l02.jpg', color: '#8a2b3d',
    resum: "Frente a la hipersexualización en redes sociales y los riesgos que implica tener sexo desde la baja autoestima, Maite ofrece consejos prácticos y demuestra que el equilibrio emocional es la clave para disfrutar del sexo y poner límites." },

  { id: 'l03', titol: 'Mi padre me vendió por una deuda de juego',
    curt: 'Mi padre me vendió', autor: 'KettyAna Rivas', editorial: 'Llibres Parcir',
    portada: 'covers/l03.jpg', color: '#8a2b3d',
    resum: "Un crudo testimonio basado en hechos reales que explora la cara más oscura de la crueldad humana y demuestra cómo la fuerza interior, el amor propio y la esperanza permiten sobrevivir al horror y recuperar la libertad." },

  { id: 'l04', titol: 'Fruits Basket Another, Vol. 1',
    curt: 'Fruits Basket Another', autor: 'Natsuki Takaya', editorial: 'Norma Editorial',
    portada: 'covers/l04.jpg', color: '#cfd4d9',
    resum: "Ambientada años después de la historia original, la tímida Sawa Mitoma comienza el instituto con la esperanza de pasar desapercibida, pero su vida da un vuelco al cruzarse con los carismáticos hijos de la familia Soma." },

  { id: 'l05', titol: '¡Pechos fuera!',
    curt: '¡Pechos fuera!', autor: 'Pepe Colubí', editorial: 'Espasa',
    portada: 'covers/l05.jpg', color: '#6d1a2b',
    resum: "Una ácida y divertidísima recopilación de artículos en la que Pepe Colubí pasa por su filtro más irreverente y sarcástico los absurdos de la sociedad actual, la televisión y la vida cotidiana." },

  { id: 'l06', titol: 'Tots els detectius es diuen Flanagan',
    curt: 'Tots els detectius es diuen Flanagan', autor: 'Andreu Martín i Jaume Ribera', editorial: 'Columna Jove',
    portada: 'covers/l06.jpg', color: '#9bcda8',
    resum: "Lo que empieza como el simple encargo de recuperar un diario íntimo robado arrastra al joven detective adolescente Johnny Flanagan a una peligrosa trama de chantajes, mafias y tráfico de bebés en las calles de Barcelona." },

  { id: 'l07', titol: 'Odessa i el món secret dels llibres',
    curt: 'Odessa', autor: 'Peter van Olmen', editorial: '',
    portada: 'covers/l07.jpg', color: '#cfa33a', metallic: true,
    resum: "Cuando su mundo se desmorona, la joven Odessa viaja a Scribópolis, una ciudad secreta habitada por grandes autores y personajes literarios, donde deberá descubrir su verdadero origen y salvar el universo de los libros de una oscura amenaza." },

  { id: 'l08', titol: 'Una entrega especial',
    curt: 'Una entrega especial', autor: 'Danielle Steel', editorial: '',
    portada: 'covers/l08.jpg', color: '#d04933',
    resum: "Tras perder a su esposa justo cuando planeaban formar una familia, Jack queda destrozado. Una generosa e inesperada propuesta de su mejor amiga le abrirá una nueva puerta hacia la esperanza, la paternidad y el amor." },

  { id: 'l09', titol: 'Maddie: La verdad de la mentira',
    curt: 'Maddie', autor: 'Gonçalo Amaral', editorial: 'Esquilo',
    portada: 'covers/l09.jpg', color: '#d6c78a',
    resum: "El exinspector jefe Gonçalo Amaral, encargado de dirigir la investigación inicial sobre la desaparición de Madeleine McCann en el Algarve, relata su versión de los hechos, las pruebas recabadas y las incógnitas que rodearon el caso." },

  { id: 'l10', titol: 'Clásicos para contar',
    curt: 'Clásicos para contar', autor: '', editorial: '',
    portada: 'covers/l10.jpg', color: '#e8a8b8',
    resum: "Una selección de grandes obras de la literatura universal adaptadas con un lenguaje ágil y cercano, ideal para leer en voz alta y despertar en los jóvenes lectores la pasión por los clásicos de siempre." }
];
